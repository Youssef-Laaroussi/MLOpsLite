"""Stored dataset previews preserve values, pagination and ownership boundaries."""

import shutil
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import polars as pl
import pytest
from fastapi import HTTPException

from apps.api.errors import NotFoundError
from apps.api.routers.datasets import preview_dataset
from packages.data.parser import TabularDataParser


@pytest.mark.parametrize('suffix', ['.csv', '.tsv', '.parquet', '.json', '.jsonl'])
def test_preview_pages_real_files_and_preserves_types(tmp_path, suffix):
    frame = pl.DataFrame({'feature': [1.5, None, 3.5], 'target': [0, 1, 2], 'text': ['first', '<script>', 'last']})
    path = tmp_path / ('dataset' + suffix)
    if suffix in ('.csv', '.tsv'):
        frame.write_csv(path, separator='\t' if suffix == '.tsv' else ',')
    elif suffix == '.parquet':
        frame.write_parquet(path)
    elif suffix == '.json':
        frame.write_json(path)
    else:
        frame.write_ndjson(path)
    page = TabularDataParser.preview(path, offset=1, limit=1)
    assert page['rows'] == [{'feature': None, 'target': 1, 'text': '<script>'}]
    assert [column['name'] for column in page['columns']] == ['feature', 'target', 'text']
    assert TabularDataParser.preview(path, offset=3, limit=1)['rows'] == []


@pytest.fixture
def service(tmp_path):
    source = tmp_path / 'source.csv'
    source.write_text('value,target\n1.25,0\n2.5,1\n')
    storage = MagicMock(default_bucket='datasets')
    storage.download_file.side_effect = lambda key, target, **kwargs: shutil.copyfile(source, target)
    return SimpleNamespace(
        get_dataset=AsyncMock(return_value=SimpleNamespace(id='owned-dataset')),
        get_versions=AsyncMock(return_value=[
            SimpleNamespace(version_num=2, row_count=2, s3_key='s3://datasets/owned/v2/data.csv'),
            SimpleNamespace(version_num=1, row_count=2, s3_key='s3://datasets/owned/v1/data.csv'),
        ]),
        storage=storage,
    )


@pytest.mark.asyncio
@pytest.mark.parametrize('version,expected_version', [(None, 2), (1, 1)])
async def test_preview_reads_selected_stored_version_and_removes_temporary_file(service, version, expected_version):
    result = await preview_dataset('owned-dataset', version=version, offset=1, limit=1, service=service)
    assert result['rows'] == [{'value': 2.5, 'target': 1}]
    assert result['version_num'] == expected_version
    assert result['total_rows'] == 2
    assert 's3_key' not in result
    key, temporary_file = service.storage.download_file.call_args.args
    assert key == f'owned/v{expected_version}/data.csv'
    assert not temporary_file.exists()


@pytest.mark.asyncio
async def test_foreign_dataset_cannot_download_any_object(service):
    service.get_dataset.return_value = None
    with pytest.raises(NotFoundError):
        await preview_dataset('foreign', version=None, offset=0, limit=50, service=service)
    service.get_versions.assert_not_called()
    service.storage.download_file.assert_not_called()


@pytest.mark.asyncio
async def test_missing_version_does_not_fall_back_to_latest(service):
    with pytest.raises(NotFoundError):
        await preview_dataset('owned-dataset', version=99, offset=0, limit=50, service=service)
    service.storage.download_file.assert_not_called()


@pytest.mark.asyncio
async def test_storage_failure_returns_safe_error(service):
    service.storage.download_file.side_effect = OSError('private connection details')
    with pytest.raises(HTTPException) as error:
        await preview_dataset('owned-dataset', version=None, offset=0, limit=50, service=service)
    assert error.value.status_code == 502
    assert 'private' not in error.value.detail
