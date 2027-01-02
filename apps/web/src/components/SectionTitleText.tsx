export function SectionTitleText({ text }: { text: string }) {
  const words = text.trim().split(/\s+/);
  const accent = words.splice(Math.max(1, words.length - 2)).join(" ");
  return <>{words.join(" ")}{accent && <> <span className="text-[#00E868]">{accent}</span></>}</>;
}
