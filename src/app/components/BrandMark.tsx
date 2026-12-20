import mark from "../../assets/icons/brandmark.svg";

export function BrandMark({ size = 24 }: { size?: number }) {
  return <img src={mark} width={size} height={size} alt="" />;
}
