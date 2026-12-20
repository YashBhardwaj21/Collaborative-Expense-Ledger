import type { KeyboardEvent } from "react";

export function handleTabListKeys(event: KeyboardEvent<HTMLElement>): void {
  const { key, currentTarget, target } = event;
  if (key !== "ArrowLeft" && key !== "ArrowRight" && key !== "Home" && key !== "End") return;
  const tabs = Array.from(currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)'));
  const current = tabs.findIndex((tab) => tab === target);
  if (current < 0) return;

  let next = current;
  switch (key) {
    case "Home": next = 0; break;
    case "End": next = tabs.length - 1; break;
    case "ArrowLeft": next = (current + tabs.length - 1) % tabs.length; break;
    case "ArrowRight": next = (current + 1) % tabs.length; break;
  }
  event.preventDefault();
  tabs[next]?.focus();
  tabs[next]?.click();
}
