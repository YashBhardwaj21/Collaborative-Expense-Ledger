import { useState } from "react";
import portraitOne from "../../assets/avatars/notionists/notionist-01.svg";
import portraitTwo from "../../assets/avatars/notionists/notionist-02.svg";
import portraitThree from "../../assets/avatars/notionists/notionist-03.svg";
import { getInitials } from "./avatar";

const portraits = [portraitOne, portraitTwo, portraitThree] as const;

export function Avatar({ name, seed }: { name: string; seed: string }) {
  const [failedSource, setFailedSource] = useState<string>();
  let hash = 0;
  for (const character of seed) {
    hash = (Math.imul(hash, 31) + character.codePointAt(0)!) >>> 0;
  }
  const source = portraits[hash % portraits.length]!;
  return (
    <span className="ledger-avatar" aria-hidden="true">
      {failedSource === source ? getInitials(name) : (
        <img src={source} alt="" onError={() => setFailedSource(source)} />
      )}
    </span>
  );
}
