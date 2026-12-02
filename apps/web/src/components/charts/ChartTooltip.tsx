import { PureComponent } from "react";
import { Tooltip as RechartsTooltip, type TooltipProps } from "recharts";
import { BiTooltip } from "./ChartKit";

type Props = Omit<TooltipProps<number | string, string>, "formatter"> & {
  valueFormatter?: (value: number, name: string) => string;
};

/** Preserve Recharts' child-discovery and cursor defaults with one app-wide style. */
export class ChartTooltip extends PureComponent<Props> {
  static displayName = "Tooltip";
  static defaultProps = RechartsTooltip.defaultProps;

  render() {
    const { content, valueFormatter, labelFormatter, wrapperStyle, ...props } = this.props;
    return <RechartsTooltip {...props}
      content={content ?? <BiTooltip valueFormatter={valueFormatter} labelFormatter={labelFormatter} />}
      isAnimationActive={false} wrapperStyle={{ zIndex: 50, pointerEvents: "none", ...wrapperStyle }} />;
  }
}
