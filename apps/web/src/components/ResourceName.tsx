import { resourceLabel } from "../utils/resourceNames";

export function ResourceName({ name }: { name: string | null | undefined }) {
  return <span title={name ?? undefined} style={{ display: "inline-block", maxWidth: "100%", verticalAlign: "middle", overflowWrap: "anywhere" }}>{resourceLabel(name)}</span>;
}
