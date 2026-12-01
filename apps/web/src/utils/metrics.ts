const labels: Record<string, string> = {
  accuracy: "Accuracy", f1: "F1", f1_score: "F1 Score", precision: "Precision", recall: "Recall",
  auc: "AUC", roc_auc: "ROC AUC", rmse: "RMSE", mse: "MSE", mae: "MAE", mape: "MAPE",
  r2: "R²", r2_score: "R²", loss: "Loss", log_loss: "Log Loss",
};
export const metricLabel = (key: string) => labels[key] ?? key;
export const numericMetrics = (values?: Record<string, unknown> | null): Record<string, number> =>
  Object.fromEntries(Object.entries(values ?? {}).filter((entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1])));
// Historical runs may only log RMSE. Preserve logged MSE when present.
export const displayMetrics = (values?: Record<string, unknown> | null): Record<string, number> => {
  const metrics = numericMetrics(values);
  if (!("mse" in metrics) && "rmse" in metrics && Number.isFinite(metrics.rmse ** 2)) {
    metrics.mse = metrics.rmse ** 2;
  }
  return metrics;
};
export const formatMetric = (value: number) => value.toLocaleString("en-US", { maximumSignificantDigits: 6 });
export const metricDirection = (key: string): "min" | "max" | undefined => {
  const name = key.toLowerCase().replace(/^(train|test|val|validation)[_/]/, "");
  if (["rmse", "mse", "mae", "mape", "smape", "loss", "log_loss", "error", "error_rate", "perplexity"].includes(name)) return "min";
  if (["accuracy", "f1", "f1_score", "precision", "recall", "auc", "roc_auc", "r2", "r2_score"].includes(name)) return "max";
  return undefined;
};
