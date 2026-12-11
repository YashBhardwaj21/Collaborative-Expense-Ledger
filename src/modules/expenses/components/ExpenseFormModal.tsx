import { CheckCircle2, AlertCircle, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useLedger } from "../../../app/providers/LedgerProvider";
import {
  createExpense,
  updateExpense,
  type UpdateExpensePatch,
} from "../../../database/repositories/expenseRepo";
import type { Expense, ExpenseShare, SplitMode } from "../../../database/types";
import { formatCurrencyAmount } from "../../../shared/currency/format";
import {
  CURRENCY_EXPONENT,
  formatMinorToMajor,
  parseMajorToMinor,
} from "../../../shared/currency/money";
import {
  calculateExpenseShares,
  SplitValidationError,
  validatePayers,
  type PayerInput,
  type SplitRequest,
} from "../split-engine";

const CATEGORIES = [
  { id: "food", label: "Food" },
  { id: "travel", label: "Travel" },
  { id: "stay", label: "Stay" },
  { id: "groceries", label: "Groceries" },
  { id: "utilities", label: "Utilities" },
  { id: "entertainment", label: "Entertainment" },
  { id: "other", label: "Other" },
] as const;

const SPLIT_MODES: ReadonlyArray<{ id: SplitMode; label: string }> = [
  { id: "equal", label: "Equal" },
  { id: "exact", label: "Exact" },
  { id: "percentage", label: "%" },
  { id: "shares", label: "Shares" },
  { id: "adjustment", label: "Adjustment" },
];

type ScopeKind = "group" | "friend";

function getTodayIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return "M";
  }
  const first = parts[0]?.[0] ?? "";
  const second = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return `${first}${second}`.toUpperCase();
}

function parseSignedMajorToMinor(raw: string, currency: string): number {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return 0;
  }
  if (trimmed.startsWith("-")) {
    const magnitude = parseMajorToMinor(trimmed.slice(1), currency);
    return magnitude === 0 ? 0 : -magnitude;
  }
  if (trimmed.startsWith("+")) {
    return parseMajorToMinor(trimmed.slice(1), currency);
  }
  return parseMajorToMinor(trimmed, currency);
}

interface ExpenseFormModalProps {
  editingExpense?: Expense | null | undefined;
  defaultGroupId?: string | undefined;
  onClose: () => void;
  onSaved?: ((expense: Expense) => void) | undefined;
}

export function ExpenseFormModal({
  editingExpense,
  defaultGroupId,
  onClose,
  onSaved,
}: ExpenseFormModalProps) {
  const { profile, friends, allFriends, groups, refreshLedger } = useLedger();

  const isEdit = Boolean(editingExpense);
  const friendsById = useMemo(
    () => new Map(allFriends.map((f) => [f.id, f])),
    [allFriends],
  );

  const initialScope: ScopeKind = editingExpense
    ? editingExpense.groupId !== undefined
      ? "group"
      : "friend"
    : defaultGroupId !== undefined || groups.length > 0
      ? "group"
      : "friend";

  const initialGroupId =
    editingExpense?.groupId ?? defaultGroupId ?? groups[0]?.id ?? "";

  const initialFriendId = useMemo(() => {
    if (editingExpense && editingExpense.groupId === undefined) {
      const candidate =
        editingExpense.shares.find((s) => s.memberId !== "me")?.memberId ??
        editingExpense.payers.find((p) => p.memberId !== "me")?.memberId;
      if (candidate) {
        return candidate;
      }
    }
    return friends[0]?.id ?? "";
  }, [editingExpense, friends]);

  const initialCurrency =
    editingExpense?.currency ??
    (initialScope === "group"
      ? (groups.find((g) => g.id === initialGroupId)?.currency ??
        profile?.defaultCurrency ??
        "INR")
      : (profile?.defaultCurrency ?? "INR"));

  const [scopeKind, setScopeKind] = useState<ScopeKind>(initialScope);
  const [selectedGroupId, setSelectedGroupId] = useState(initialGroupId);
  const [selectedFriendId, setSelectedFriendId] = useState(initialFriendId);
  const [currency, setCurrency] = useState(initialCurrency);

  const [description, setDescription] = useState(
    editingExpense?.description ?? "",
  );
  const [amountInput, setAmountInput] = useState(() =>
    editingExpense
      ? formatMinorToMajor(editingExpense.totalMinor, editingExpense.currency)
      : "",
  );
  const [date, setDate] = useState(editingExpense?.date ?? getTodayIsoDate());
  const [category, setCategory] = useState(editingExpense?.category ?? "food");
  const [note, setNote] = useState(editingExpense?.note ?? "");
  const [isRefund, setIsRefund] = useState(editingExpense?.isRefund ?? false);

  // Payers state
  const [isMultiPayer, setIsMultiPayer] = useState(
    () => (editingExpense?.payers.length ?? 1) > 1,
  );
  const [singlePayerId, setSinglePayerId] = useState(() => {
    const baseEligible =
      initialScope === "group"
        ? (groups.find((g) => g.id === initialGroupId)?.memberIds ?? [])
        : initialFriendId
          ? ["me", initialFriendId]
          : ["me"];
    const storedMembers = editingExpense
      ? [
          ...editingExpense.payers.map((p) => p.memberId),
          ...editingExpense.shares.map((s) => s.memberId),
        ]
      : [];
    const mergedEligible = Array.from(
      new Set([...baseEligible, ...storedMembers]),
    );
    const storedPayer = editingExpense?.payers[0]?.memberId;
    if (storedPayer && mergedEligible.includes(storedPayer)) {
      return storedPayer;
    }
    if (mergedEligible.includes("me")) {
      return "me";
    }
    return mergedEligible[0] ?? "me";
  });
  const [multiPayerInputs, setMultiPayerInputs] = useState<
    Record<string, string>
  >(() => {
    const map: Record<string, string> = {};
    if (editingExpense) {
      for (const p of editingExpense.payers) {
        map[p.memberId] = formatMinorToMajor(
          p.paidMinor,
          editingExpense.currency,
        );
      }
    }
    return map;
  });

  // Split state
  const [splitMode, setSplitMode] = useState<SplitMode>(
    editingExpense?.splitMode ?? "equal",
  );

  const eligibleMemberIds = useMemo(() => {
    let baseMembers: string[];
    if (scopeKind === "group") {
      const group = groups.find((g) => g.id === selectedGroupId);
      baseMembers = group ? group.memberIds : [];
    } else {
      baseMembers = selectedFriendId ? ["me", selectedFriendId] : ["me"];
    }

    if (
      editingExpense &&
      ((scopeKind === "group" && editingExpense.groupId === selectedGroupId) ||
        (scopeKind === "friend" &&
          editingExpense.groupId === undefined &&
          selectedFriendId === initialFriendId))
    ) {
      const storedMembers = [
        ...editingExpense.payers.map((p) => p.memberId),
        ...editingExpense.shares.map((s) => s.memberId),
      ];
      return Array.from(new Set([...baseMembers, ...storedMembers]));
    }

    return baseMembers;
  }, [
    scopeKind,
    groups,
    selectedGroupId,
    selectedFriendId,
    initialFriendId,
    editingExpense,
  ]);

  const [selectedParticipants, setSelectedParticipants] = useState<string[]>(
    () => {
      if (editingExpense) {
        return editingExpense.shares.map((s) => s.memberId);
      }
      return eligibleMemberIds;
    },
  );

  const [splitInputs, setSplitInputs] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    if (!editingExpense) {
      return map;
    }
    for (const share of editingExpense.shares) {
      switch (editingExpense.splitMode) {
        case "exact":
          map[share.memberId] = formatMinorToMajor(
            share.owedMinor,
            editingExpense.currency,
          );
          break;
        case "percentage":
        case "shares":
          if (share.inputValue !== undefined) {
            map[share.memberId] = String(share.inputValue);
          }
          break;
        case "adjustment":
          if (share.inputValue !== undefined) {
            const sign = share.inputValue < 0 ? "-" : "";
            map[share.memberId] =
              `${sign}${formatMinorToMajor(Math.abs(share.inputValue), editingExpense.currency)}`;
          }
          break;
        case "equal":
          break;
      }
    }
    return map;
  });

  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const descriptionRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    descriptionRef.current?.focus();
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  // Sync eligible participants & currency when user switches scope/group/friend
  function handleScopeChange(nextScope: ScopeKind): void {
    if (nextScope === scopeKind) {
      return;
    }
    setScopeKind(nextScope);
    if (nextScope === "group") {
      const targetGroup =
        groups.find((g) => g.id === selectedGroupId) ?? groups[0];
      if (targetGroup) {
        setSelectedGroupId(targetGroup.id);
        setCurrency(targetGroup.currency);
        setSelectedParticipants(targetGroup.memberIds);
        if (!targetGroup.memberIds.includes(singlePayerId)) {
          setSinglePayerId(targetGroup.memberIds[0] ?? "me");
        }
      }
    } else {
      const targetFriend = friends[0];
      if (targetFriend) {
        setSelectedFriendId(targetFriend.id);
        setSelectedParticipants(["me", targetFriend.id]);
      } else {
        setSelectedParticipants(["me"]);
      }
      setCurrency(profile?.defaultCurrency ?? "INR");
      setSinglePayerId("me");
    }
  }

  function handleGroupChange(nextGroupId: string): void {
    setSelectedGroupId(nextGroupId);
    const group = groups.find((g) => g.id === nextGroupId);
    if (group) {
      setCurrency(group.currency);
      setSelectedParticipants(group.memberIds);
      if (!group.memberIds.includes(singlePayerId)) {
        setSinglePayerId(group.memberIds[0] ?? "me");
      }
    }
  }

  function handleFriendChange(nextFriendId: string): void {
    setSelectedFriendId(nextFriendId);
    const baseMembers = nextFriendId ? ["me", nextFriendId] : ["me"];
    const nextMembers =
      editingExpense &&
      editingExpense.groupId === undefined &&
      nextFriendId === initialFriendId
        ? Array.from(
            new Set([
              ...baseMembers,
              ...editingExpense.payers.map((p) => p.memberId),
              ...editingExpense.shares.map((s) => s.memberId),
            ]),
          )
        : baseMembers;

    const allowedSet = new Set(nextMembers);
    setSelectedParticipants(nextMembers);
    setMultiPayerInputs((prev) => {
      const filtered: Record<string, string> = {};
      for (const [key, val] of Object.entries(prev)) {
        if (allowedSet.has(key)) {
          filtered[key] = val;
        }
      }
      return filtered;
    });
    setSplitInputs((prev) => {
      const filtered: Record<string, string> = {};
      for (const [key, val] of Object.entries(prev)) {
        if (allowedSet.has(key)) {
          filtered[key] = val;
        }
      }
      return filtered;
    });
    if (!nextMembers.includes(singlePayerId)) {
      setSinglePayerId("me");
    }
  }

  function resolveMemberLabel(memberId: string): string {
    if (memberId === "me") {
      return `You (${profile?.displayName ?? "Me"})`;
    }
    return friendsById.get(memberId)?.name ?? "Unknown Member";
  }

  function toggleParticipant(memberId: string): void {
    setSelectedParticipants((prev) =>
      prev.includes(memberId)
        ? prev.filter((id) => id !== memberId)
        : [...prev, memberId],
    );
  }

  // Parse totalMinor safely via parseMajorToMinor
  const parsedTotal = useMemo(() => {
    if (amountInput.trim().length === 0) {
      return { totalMinor: null, error: "Enter an expense amount." };
    }
    try {
      const minor = parseMajorToMinor(amountInput, currency);
      if (minor <= 0) {
        return { totalMinor: null, error: "Amount must be greater than zero." };
      }
      return { totalMinor: minor, error: null };
    } catch (error) {
      return {
        totalMinor: null,
        error: error instanceof Error ? error.message : "Invalid amount.",
      };
    }
  }, [amountInput, currency]);

  // Build & validate payers via validatePayers
  const payerValidation = useMemo(() => {
    if (parsedTotal.totalMinor === null) {
      return {
        payers: [] as PayerInput[],
        isValid: false,
        statusLabel: "Enter amount first",
        isMismatch: false,
      };
    }
    const totalMinor = parsedTotal.totalMinor;

    if (!isMultiPayer) {
      if (!eligibleMemberIds.includes(singlePayerId)) {
        return {
          payers: [] as PayerInput[],
          isValid: false,
          statusLabel: "Selected payer is not eligible for this scope",
          isMismatch: true,
        };
      }
      const payers: PayerInput[] = [
        { memberId: singlePayerId, paidMinor: totalMinor },
      ];
      try {
        validatePayers(totalMinor, payers);
        return {
          payers,
          isValid: true,
          statusLabel: `Matched · Remaining ${formatMinorToMajor(0, currency)}`,
          isMismatch: false,
        };
      } catch (error) {
        return {
          payers: [],
          isValid: false,
          statusLabel:
            error instanceof Error ? error.message : "Invalid payer.",
          isMismatch: true,
        };
      }
    }

    const payers: PayerInput[] = [];
    let paidSumBig = 0n;
    try {
      for (const memberId of eligibleMemberIds) {
        const raw = (multiPayerInputs[memberId] ?? "").trim();
        if (raw.length === 0) {
          continue;
        }
        const paidMinor = parseMajorToMinor(raw, currency);
        if (paidMinor > 0) {
          payers.push({ memberId, paidMinor });
          paidSumBig += BigInt(paidMinor);
        }
      }
      validatePayers(totalMinor, payers);
      return {
        payers,
        isValid: true,
        statusLabel: `Matched · Remaining ${formatMinorToMajor(0, currency)}`,
        isMismatch: false,
      };
    } catch {
      const diffBig = BigInt(totalMinor) - paidSumBig;
      const absDiffBig = diffBig < 0n ? -diffBig : diffBig;
      if (absDiffBig > BigInt(Number.MAX_SAFE_INTEGER)) {
        return {
          payers: [],
          isValid: false,
          statusLabel:
            diffBig > 0n
              ? "Remaining amount exceeds safe limit"
              : "Over by more than maximum supported amount",
          isMismatch: true,
        };
      }
      if (diffBig > 0n) {
        return {
          payers: [],
          isValid: false,
          statusLabel: `Remaining ${formatCurrencyAmount(Number(absDiffBig), currency)}`,
          isMismatch: true,
        };
      }
      return {
        payers: [],
        isValid: false,
        statusLabel: `Over by ${formatCurrencyAmount(Number(absDiffBig), currency)}`,
        isMismatch: true,
      };
    }
  }, [
    parsedTotal.totalMinor,
    isMultiPayer,
    singlePayerId,
    eligibleMemberIds,
    multiPayerInputs,
    currency,
  ]);

  // Compute & validate shares via calculateExpenseShares
  const splitValidation = useMemo(() => {
    if (parsedTotal.totalMinor === null) {
      return {
        shares: [] as ExpenseShare[],
        isValid: false,
        message: "Enter a valid total amount to preview split.",
      };
    }
    const totalMinor = parsedTotal.totalMinor;
    const activeIds = eligibleMemberIds.filter((id) =>
      selectedParticipants.includes(id),
    );

    if (activeIds.length === 0) {
      return {
        shares: [] as ExpenseShare[],
        isValid: false,
        message: "Select at least one participant.",
      };
    }

    try {
      let request: SplitRequest;
      switch (splitMode) {
        case "equal":
          request = {
            mode: "equal",
            totalMinor,
            participantIds: activeIds,
          };
          break;
        case "exact":
          request = {
            mode: "exact",
            totalMinor,
            entries: activeIds.map((memberId) => {
              const raw = (splitInputs[memberId] ?? "").trim();
              return {
                memberId,
                owedMinor: raw.length === 0 ? 0 : parseMajorToMinor(raw, currency),
              };
            }),
          };
          break;
        case "percentage":
          request = {
            mode: "percentage",
            totalMinor,
            entries: activeIds.map((memberId) => {
              const raw = (splitInputs[memberId] ?? "").trim();
              const num = raw.length === 0 ? 0 : Number(raw);
              return { memberId, percentage: num };
            }),
          };
          break;
        case "shares":
          request = {
            mode: "shares",
            totalMinor,
            entries: activeIds.map((memberId) => {
              const raw = (splitInputs[memberId] ?? "").trim();
              const num = raw.length === 0 ? 1 : Number(raw);
              return { memberId, weight: num };
            }),
          };
          break;
        case "adjustment":
          request = {
            mode: "adjustment",
            totalMinor,
            entries: activeIds.map((memberId) => {
              const raw = (splitInputs[memberId] ?? "").trim();
              return {
                memberId,
                adjustmentMinor:
                  raw.length === 0 ? 0 : parseSignedMajorToMinor(raw, currency),
              };
            }),
          };
          break;
      }

      const shares = calculateExpenseShares(request);
      return {
        shares,
        isValid: true,
        message: `Split balanced · Total ${formatCurrencyAmount(totalMinor, currency)}`,
      };
    } catch (error) {
      if (error instanceof SplitValidationError) {
        if (error.code === "NEGATIVE_SHARE") {
          const match = /for "([^"]+)"/.exec(error.message);
          const memberName = match?.[1]
            ? resolveMemberLabel(match[1])
            : "a participant";
          return {
            shares: [] as ExpenseShare[],
            isValid: false,
            message: `Adjustment causes ${memberName}'s share to drop below 0`,
          };
        }
        return {
          shares: [] as ExpenseShare[],
          isValid: false,
          message: error.message,
        };
      }
      return {
        shares: [] as ExpenseShare[],
        isValid: false,
        message:
          error instanceof Error ? error.message : "Invalid split values.",
      };
    }
  }, [
    parsedTotal.totalMinor,
    eligibleMemberIds,
    selectedParticipants,
    splitMode,
    splitInputs,
    currency,
  ]);

  const sharesByMember = useMemo(
    () => new Map(splitValidation.shares.map((s) => [s.memberId, s])),
    [splitValidation.shares],
  );

  const friendOptions = useMemo(() => {
    const options = friends.map((f) => ({ id: f.id, label: f.name }));
    if (
      editingExpense &&
      editingExpense.groupId === undefined &&
      initialFriendId &&
      !friends.some((f) => f.id === initialFriendId)
    ) {
      const historical = friendsById.get(initialFriendId);
      const statusSuffix =
        historical?.deletedAt !== undefined ? " (Deleted)" : " (Archived)";
      options.unshift({
        id: initialFriendId,
        label: historical
          ? `${historical.name}${statusSuffix}`
          : "Unknown Friend (Archived)",
      });
    }
    return options;
  }, [friends, editingExpense, initialFriendId, friendsById]);

  const isScopeValid =
    scopeKind === "group"
      ? selectedGroupId.length > 0
      : selectedFriendId.length > 0 &&
        (payerValidation.payers.some((p) => p.memberId === selectedFriendId) ||
          splitValidation.shares.some((s) => s.memberId === selectedFriendId));

  const canSubmit =
    !isSubmitting &&
    description.trim().length > 0 &&
    parsedTotal.totalMinor !== null &&
    payerValidation.isValid &&
    splitValidation.isValid &&
    isScopeValid;

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!canSubmit || parsedTotal.totalMinor === null) {
      return;
    }

    setSubmitError(null);
    setIsSubmitting(true);

    let saved: Expense;
    try {
      const trimmedDescription = description.trim();
      const trimmedNote = note.trim();
      const targetGroupId =
        scopeKind === "group" ? selectedGroupId : undefined;

      if (editingExpense) {
        const patch: UpdateExpensePatch = {
          groupId: targetGroupId,
          description: trimmedDescription,
          totalMinor: parsedTotal.totalMinor,
          currency,
          category,
          date,
          splitMode,
          payers: payerValidation.payers,
          shares: splitValidation.shares,
          isRefund,
        };
        if (trimmedNote.length > 0) {
          patch.note = trimmedNote;
        } else if (editingExpense.note !== undefined) {
          patch.note = undefined;
        }
        saved = await updateExpense(editingExpense.id, patch);
      } else {
        saved = await createExpense({
          groupId: targetGroupId,
          description: trimmedDescription,
          totalMinor: parsedTotal.totalMinor,
          currency,
          category,
          date,
          splitMode,
          payers: payerValidation.payers,
          shares: splitValidation.shares,
          ...(trimmedNote.length > 0 ? { note: trimmedNote } : {}),
          ...(isRefund ? { isRefund: true } : {}),
        });
      }
    } catch (error) {
      setSubmitError(
        error instanceof Error ? error.message : "Unable to save expense.",
      );
      setIsSubmitting(false);
      return;
    }

    onSaved?.(saved);
    try {
      await refreshLedger();
    } catch {
      // Expense is already committed; avoid re-enabling duplicate save
    }
    onClose();
  }

  const scopeSubtitle =
    scopeKind === "group"
      ? (groups.find((g) => g.id === selectedGroupId)?.name ?? "Group Expense")
      : selectedFriendId
        ? `1-to-1 with ${resolveMemberLabel(selectedFriendId)}`
        : "1-to-1 Expense";

  const currencyCodes = Object.keys(CURRENCY_EXPONENT);

  return (
    <div
      className="modal-backdrop expense-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="expense-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="modal-card expense-modal-card">
        {/* Sticky Header */}
        <header className="expense-modal-header">
          <div>
            <h2 id="expense-modal-title" className="expense-modal-title">
              {isEdit ? "Edit Expense" : "Add Expense"}
            </h2>
            <p className="expense-modal-subtitle">{scopeSubtitle}</p>
          </div>
          <button
            type="button"
            className="expense-close-btn"
            onClick={onClose}
            aria-label="Close modal"
          >
            <X size={18} strokeWidth={1.75} />
          </button>
        </header>

        <form
          className="expense-modal-form"
          onSubmit={(e) => void handleSubmit(e)}
        >
          <div className="expense-modal-body">
            {/* Section 1: Context & Scope */}
            <section className="expense-section" aria-label="Context and Scope">
              <div className="scope-toggle" role="group" aria-label="Expense scope">
                <button
                  type="button"
                  className={
                    scopeKind === "group"
                      ? "segmented-tab is-active"
                      : "segmented-tab"
                  }
                  onClick={() => handleScopeChange("group")}
                  disabled={groups.length === 0 || isSubmitting}
                >
                  Group Expense
                </button>
                <button
                  type="button"
                  className={
                    scopeKind === "friend"
                      ? "segmented-tab is-active"
                      : "segmented-tab"
                  }
                  onClick={() => handleScopeChange("friend")}
                  disabled={isSubmitting}
                >
                  1-to-1 with Friend
                </button>
              </div>

              {scopeKind === "group" ? (
                <div className="form-field">
                  <label htmlFor="expense-group" className="form-label">
                    Group
                  </label>
                  <select
                    id="expense-group"
                    className="form-select"
                    value={selectedGroupId}
                    onChange={(e) => handleGroupChange(e.target.value)}
                    disabled={isSubmitting}
                  >
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name} ({g.currency})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="expense-two-col">
                  <div className="form-field">
                    <label htmlFor="expense-friend" className="form-label">
                      Friend
                    </label>
                    <select
                      id="expense-friend"
                      className="form-select"
                      value={selectedFriendId}
                      onChange={(e) => handleFriendChange(e.target.value)}
                      disabled={isSubmitting || friendOptions.length === 0}
                    >
                      {friendOptions.length === 0 ? (
                        <option value="">No active friends</option>
                      ) : (
                        friendOptions.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.label}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                  <div className="form-field">
                    <label htmlFor="expense-currency" className="form-label">
                      Currency
                    </label>
                    <select
                      id="expense-currency"
                      className="form-select"
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value)}
                      disabled={isSubmitting}
                    >
                      {currencyCodes.map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </section>

            {/* Section 2: Core Expense Details */}
            <section className="expense-section" aria-label="Core Expense Details">
              <div className="form-field">
                <label htmlFor="expense-description" className="form-label">
                  Description <span className="required-mark">*</span>
                </label>
                <input
                  ref={descriptionRef}
                  id="expense-description"
                  type="text"
                  className="form-input"
                  placeholder="Baga Beach Shack Dinner"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  disabled={isSubmitting}
                  required
                />
              </div>

              <div className="expense-two-col">
                <div className="form-field">
                  <label htmlFor="expense-amount" className="form-label">
                    Amount <span className="required-mark">*</span>
                  </label>
                  <div className="currency-input-wrap">
                    <span className="currency-prefix-badge">{currency}</span>
                    <input
                      id="expense-amount"
                      type="text"
                      inputMode="decimal"
                      className="form-input currency-input tabular-currency"
                      placeholder={formatMinorToMajor(0, currency)}
                      value={amountInput}
                      onChange={(e) => setAmountInput(e.target.value)}
                      disabled={isSubmitting}
                      required
                    />
                  </div>
                  {parsedTotal.error && amountInput.trim().length > 0 && (
                    <span className="field-inline-error">{parsedTotal.error}</span>
                  )}
                </div>

                <div className="form-field">
                  <label htmlFor="expense-date" className="form-label">
                    Date <span className="required-mark">*</span>
                  </label>
                  <input
                    id="expense-date"
                    type="date"
                    className="form-input tabular-currency"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    disabled={isSubmitting}
                    required
                  />
                </div>
              </div>

              <div className="expense-two-col">
                <div className="form-field">
                  <label htmlFor="expense-category" className="form-label">
                    Category
                  </label>
                  <select
                    id="expense-category"
                    className="form-select"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    disabled={isSubmitting}
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-field">
                  <label htmlFor="expense-note" className="form-label">
                    Optional Note
                  </label>
                  <input
                    id="expense-note"
                    type="text"
                    className="form-input"
                    placeholder="Add a note..."
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    disabled={isSubmitting}
                  />
                </div>
              </div>

              <div className="refund-toggle-card">
                <div className="group-switch-row">
                  <div>
                    <span id="refund-toggle-label" className="form-label">
                      Mark as Refund / Reimbursement
                    </span>
                    <p className="form-helper">
                      Total stays positive. Payer is the person returning money;
                      split assigns who receives it.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isRefund}
                    aria-labelledby="refund-toggle-label"
                    className={
                      isRefund ? "toggle-switch is-on" : "toggle-switch"
                    }
                    onClick={() => setIsRefund((prev) => !prev)}
                    disabled={isSubmitting}
                  >
                    <span className="toggle-thumb" />
                  </button>
                </div>
              </div>
            </section>

            {/* Section 3: Paid By */}
            <section className="expense-section" aria-label="Paid By">
              <div className="section-header-row">
                <h3 className="expense-section-heading">Paid By</h3>
                <div className="archive-toggle-wrap">
                  <span id="multi-payer-label" className="archive-toggle-label">
                    Multiple payers
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isMultiPayer}
                    aria-labelledby="multi-payer-label"
                    className={
                      isMultiPayer ? "toggle-switch is-on" : "toggle-switch"
                    }
                    onClick={() => setIsMultiPayer((prev) => !prev)}
                    disabled={isSubmitting}
                  >
                    <span className="toggle-thumb" />
                  </button>
                </div>
              </div>

              {!isMultiPayer ? (
                <select
                  aria-label="Single payer"
                  className="form-select"
                  value={singlePayerId}
                  onChange={(e) => setSinglePayerId(e.target.value)}
                  disabled={isSubmitting}
                >
                  {eligibleMemberIds.map((id) => (
                    <option key={id} value={id}>
                      {resolveMemberLabel(id)}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="multi-payer-box">
                  {eligibleMemberIds.map((memberId) => (
                    <div key={memberId} className="multi-payer-row">
                      <span className="multi-payer-name">
                        {resolveMemberLabel(memberId)}
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={`Amount paid by ${resolveMemberLabel(memberId)}`}
                        className="form-input split-value-input tabular-currency"
                        placeholder={formatMinorToMajor(0, currency)}
                        value={multiPayerInputs[memberId] ?? ""}
                        onChange={(e) =>
                          setMultiPayerInputs((prev) => ({
                            ...prev,
                            [memberId]: e.target.value,
                          }))
                        }
                        disabled={isSubmitting}
                      />
                    </div>
                  ))}
                  <div
                    className={
                      payerValidation.isValid
                        ? "validation-pill is-valid tabular-currency"
                        : "validation-pill is-invalid tabular-currency"
                    }
                  >
                    {payerValidation.statusLabel}
                  </div>
                </div>
              )}
            </section>

            {/* Section 4: Split Configuration */}
            <section
              className="split-config-card"
              aria-label="Split Configuration"
            >
              <div
                className="split-mode-tabs"
                role="tablist"
                aria-label="Split mode"
              >
                {SPLIT_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    role="tab"
                    aria-selected={splitMode === m.id}
                    className={
                      splitMode === m.id
                        ? "segmented-tab is-active"
                        : "segmented-tab"
                    }
                    onClick={() => setSplitMode(m.id)}
                    disabled={isSubmitting}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="split-rows-list">
                {eligibleMemberIds.map((memberId) => {
                  const isIncluded = selectedParticipants.includes(memberId);
                  const computed = sharesByMember.get(memberId);
                  const label = resolveMemberLabel(memberId);

                  let adjustmentBreakdown: string | null = null;
                  if (
                    splitMode === "adjustment" &&
                    computed &&
                    computed.inputValue !== undefined
                  ) {
                    const adj = computed.inputValue;
                    const base = computed.owedMinor - adj;
                    const baseFmt = formatCurrencyAmount(base, currency);
                    const adjAbsFmt = formatCurrencyAmount(
                      Math.abs(adj),
                      currency,
                    );
                    adjustmentBreakdown =
                      adj >= 0
                        ? `Base ${baseFmt} + ${adjAbsFmt}`
                        : `Base ${baseFmt} - ${adjAbsFmt}`;
                  }

                  return (
                    <div key={memberId} className="split-participant-row">
                      <label className="split-participant-check">
                        <input
                          type="checkbox"
                          checked={isIncluded}
                          onChange={() => toggleParticipant(memberId)}
                          disabled={isSubmitting}
                        />
                        <span
                          className="avatar-circle split-avatar"
                          aria-hidden="true"
                        >
                          {getInitials(label)}
                        </span>
                        <span className="split-participant-name">{label}</span>
                      </label>

                      <div className="split-participant-right">
                        {isIncluded && splitMode !== "equal" && (
                          <input
                            type="text"
                            inputMode={
                              splitMode === "adjustment" ? "text" : "decimal"
                            }
                            aria-label={`${splitMode} value for ${label}`}
                            className="form-input split-value-input tabular-currency"
                            placeholder={
                              splitMode === "percentage"
                                ? "0%"
                                : splitMode === "shares"
                                  ? "1"
                                  : formatMinorToMajor(0, currency)
                            }
                            value={splitInputs[memberId] ?? ""}
                            onChange={(e) =>
                              setSplitInputs((prev) => ({
                                ...prev,
                                [memberId]: e.target.value,
                              }))
                            }
                            disabled={isSubmitting}
                          />
                        )}

                        <div className="split-computed-col">
                          <span className="split-computed-amount tabular-currency">
                            {isIncluded && computed
                              ? formatCurrencyAmount(
                                  computed.owedMinor,
                                  currency,
                                )
                              : formatCurrencyAmount(0, currency)}
                          </span>
                          {adjustmentBreakdown && (
                            <span className="split-breakdown tabular-currency">
                              {adjustmentBreakdown}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div
                className={
                  splitValidation.isValid
                    ? "split-footer-bar is-valid tabular-currency"
                    : "split-footer-bar is-invalid tabular-currency"
                }
                role={splitValidation.isValid ? "status" : "alert"}
              >
                {splitValidation.isValid ? (
                  <CheckCircle2 size={16} strokeWidth={1.75} />
                ) : (
                  <AlertCircle size={16} strokeWidth={1.75} />
                )}
                <span>{splitValidation.message}</span>
              </div>
            </section>

            {submitError && (
              <p className="form-error" role="alert">
                {submitError}
              </p>
            )}
          </div>

          {/* Sticky Footer */}
          <footer className="expense-modal-footer">
            <button
              type="button"
              className="btn-secondary modal-cancel-btn"
              onClick={onClose}
              disabled={isSubmitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn-primary expense-save-btn"
              disabled={!canSubmit}
            >
              {isSubmitting
                ? "Saving..."
                : isEdit
                  ? "Save Changes"
                  : "Save Expense"}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
