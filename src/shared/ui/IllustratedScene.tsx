import coffee from "../../assets/illustrations/open-doodles/coffee.svg";
import floating from "../../assets/illustrations/open-doodles/float.svg";
import receipt from "../../assets/illustrations/custom/receipt.svg";

const artwork = { coffee, floating, receipt };

export function IllustratedScene({ scene }: { scene: keyof typeof artwork }) {
  return (
    <div className={`illustrated-scene scene-${scene}`} aria-hidden="true">
      <img src={artwork[scene]} alt="" />
    </div>
  );
}
