import { AlertTriangle, Plus, Users } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLedger } from "../../../app/providers/LedgerProvider";
import { RepositoryError } from "../../../database/repositories/errors";
import {
  archiveFriend,
  createFriend,
  softDeleteFriend,
  unarchiveFriend,
  updateFriend,
  type UpdateFriendPatch,
} from "../../../database/repositories/friendRepo";
import {
  addMember,
  createGroup,
  removeMember,
  restoreGroup,
  softDeleteGroup,
  updateGroup,
  type CreateGroupInput,
  type UpdateGroupPatch,
} from "../../../database/repositories/groupRepo";
import type { Friend, Group } from "../../../database/types";
import { calculateGroupBalances } from "../../balances";
import { FriendCard } from "./FriendCard";
import { FriendForm, type FriendDraft } from "./FriendForm";
import { FriendFormModal } from "./FriendFormModal";
import { GroupCard } from "../../groups/components/GroupCard";
import { GroupDetailPane } from "../../groups/components/GroupDetailPane";
import { GroupFormModal } from "../../groups/components/GroupFormModal";

type SubTab = "groups" | "friends";

function useIsDesktopLayout(): boolean {
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window === "undefined"
      ? true
      : window.matchMedia("(min-width: 1024px)").matches,
  );

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const mq = window.matchMedia("(min-width: 1024px)");
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return isDesktop;
}

export function FriendsGroupsView({
  defaultGroupId,
  onAddExpense,
  onInspectedGroupChange,
  onSettleGroup,
}: {
  defaultGroupId?: string | undefined;
  onAddExpense: (defaultGroupId?: string) => void;
  onInspectedGroupChange?: ((groupId: string | undefined) => void) | undefined;
  onSettleGroup?: ((groupId: string) => void) | undefined;
}) {
  const {
    profile,
    friends,
    archivedFriends,
    allFriends,
    groups,
    deletedGroups,
    expenses,
    settlements,
    crossGroupSummary,
    refreshLedger,
  } = useLedger();

  const isDesktop = useIsDesktopLayout();
  const [activeTab, setActiveTab] = useState<SubTab>("groups");

  // Friends tab state
  const [showArchived, setShowArchived] = useState(false);
  const [editingFriend, setEditingFriend] = useState<Friend | null>(null);
  const [friendDraft, setFriendDraft] = useState<FriendDraft>({
    name: "",
    upiVpa: "",
  });
  const [isFriendSaving, setIsFriendSaving] = useState(false);
  const [mobileModalMode, setMobileModalMode] = useState<
    "create" | "edit" | null
  >(null);
  const [deleteBlockedFriend, setDeleteBlockedFriend] = useState<Friend | null>(
    null,
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const friendEditorSessionRef = useRef(0);

  // Groups tab state
  const [showDeletedGroups, setShowDeletedGroups] = useState(false);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(
    defaultGroupId ?? null,
  );

  useEffect(() => {
    if (defaultGroupId !== undefined) {
      setActiveTab("groups");
      setSelectedGroupId(defaultGroupId);
    }
  }, [defaultGroupId]);
  const [groupModalMode, setGroupModalMode] = useState<
    "create" | "edit" | null
  >(null);
  const [editingGroup, setEditingGroup] = useState<Group | null>(null);
  const [groupIntegrityError, setGroupIntegrityError] = useState<string | null>(
    null,
  );

  const visibleFriends = showArchived
    ? [...friends, ...archivedFriends]
    : friends;

  const visibleGroups = useMemo(
    () => (showDeletedGroups ? [...groups, ...deletedGroups] : groups),
    [showDeletedGroups, groups, deletedGroups],
  );

  useEffect(() => {
    if (!isDesktop) {
      return;
    }
    if (visibleGroups.length === 0) {
      setSelectedGroupId(null);
      return;
    }
    if (
      selectedGroupId === null ||
      !visibleGroups.some((g) => g.id === selectedGroupId)
    ) {
      setSelectedGroupId(visibleGroups[0]?.id ?? null);
    }
  }, [isDesktop, visibleGroups, selectedGroupId]);

  const selectedGroup =
    visibleGroups.find((g) => g.id === selectedGroupId) ?? null;

  useEffect(() => {
    if (activeTab === "groups" && selectedGroup) {
      onInspectedGroupChange?.(selectedGroup.id);
    } else {
      onInspectedGroupChange?.(undefined);
    }
  }, [activeTab, selectedGroup, onInspectedGroupChange]);

  const groupBalancesMap = useMemo(() => {
    const map = new Map<
      string,
      ReturnType<typeof calculateGroupBalances>
    >();
    for (const group of visibleGroups) {
      map.set(group.id, calculateGroupBalances(group.id, expenses, settlements));
    }
    return map;
  }, [visibleGroups, expenses, settlements]);

  // Friend handlers
  async function handleCreateFriend(input: {
    name: string;
    upiVpa?: string;
  }): Promise<void> {
    const sessionAtStart = friendEditorSessionRef.current;
    setActionError(null);
    setDeleteBlockedFriend(null);
    setIsFriendSaving(true);
    try {
      await createFriend(input);
      if (friendEditorSessionRef.current === sessionAtStart) {
        setFriendDraft({ name: "", upiVpa: "" });
      }
      try {
        await refreshLedger();
      } catch (error) {
        setActionError(
          error instanceof Error
            ? `Friend saved, but failed to refresh: ${error.message}`
            : "Friend saved, but failed to refresh.",
        );
      }
    } finally {
      setIsFriendSaving(false);
    }
  }

  async function handleUpdateFriend(
    id: string,
    patch: UpdateFriendPatch,
  ): Promise<void> {
    const sessionAtStart = friendEditorSessionRef.current;
    setActionError(null);
    setDeleteBlockedFriend(null);
    setIsFriendSaving(true);
    try {
      await updateFriend(id, patch);
      if (
        isDesktop &&
        mobileModalMode === null &&
        friendEditorSessionRef.current === sessionAtStart
      ) {
        setEditingFriend(null);
        setFriendDraft({ name: "", upiVpa: "" });
      }
      try {
        await refreshLedger();
      } catch (error) {
        setActionError(
          error instanceof Error
            ? `Friend updated, but failed to refresh: ${error.message}`
            : "Friend updated, but failed to refresh.",
        );
      }
    } finally {
      setIsFriendSaving(false);
    }
  }

  async function handleToggleArchive(friend: Friend): Promise<void> {
    const sessionAtStart = friendEditorSessionRef.current;
    setActionError(null);
    setDeleteBlockedFriend(null);
    try {
      if (friend.archivedAt !== undefined) {
        await unarchiveFriend(friend.id);
      } else {
        await archiveFriend(friend.id);
      }
      if (
        friendEditorSessionRef.current === sessionAtStart &&
        editingFriend?.id === friend.id
      ) {
        setEditingFriend(null);
        setFriendDraft({ name: "", upiVpa: "" });
      }
      await refreshLedger();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "Unable to update friend.",
      );
    }
  }

  async function handleDeleteFriend(friend: Friend): Promise<void> {
    const sessionAtStart = friendEditorSessionRef.current;
    setActionError(null);
    setDeleteBlockedFriend(null);
    try {
      await softDeleteFriend(friend.id);
      if (
        friendEditorSessionRef.current === sessionAtStart &&
        editingFriend?.id === friend.id
      ) {
        setEditingFriend(null);
        setFriendDraft({ name: "", upiVpa: "" });
      }
      await refreshLedger();
    } catch (error) {
      if (
        error instanceof RepositoryError &&
        error.code === "REFERENCED_ENTITY"
      ) {
        setDeleteBlockedFriend(friend);
      } else {
        setActionError(
          error instanceof Error ? error.message : "Unable to delete friend.",
        );
      }
    }
  }

  async function handleArchiveInstead(): Promise<void> {
    if (!deleteBlockedFriend) {
      return;
    }
    const target = deleteBlockedFriend;
    setDeleteBlockedFriend(null);
    await handleToggleArchive(target);
  }

  function openAddFriend(): void {
    friendEditorSessionRef.current += 1;
    setDeleteBlockedFriend(null);
    setActionError(null);
    setEditingFriend(null);
    setFriendDraft({ name: "", upiVpa: "" });
    if (!isDesktop) {
      setMobileModalMode("create");
    }
  }

  function openEditFriend(friend: Friend): void {
    friendEditorSessionRef.current += 1;
    setDeleteBlockedFriend(null);
    setActionError(null);
    setEditingFriend(friend);
    setFriendDraft({ name: friend.name, upiVpa: friend.upiVpa ?? "" });
    if (!isDesktop) {
      setMobileModalMode("edit");
    }
  }

  function cancelFriendEdit(): void {
    friendEditorSessionRef.current += 1;
    setEditingFriend(null);
    setFriendDraft({ name: "", upiVpa: "" });
  }

  // Group handlers
  async function handleCreateGroup(input: CreateGroupInput): Promise<void> {
    setGroupIntegrityError(null);
    const created = await createGroup(input);
    await refreshLedger();
    setSelectedGroupId(created.id);
  }

  async function handleUpdateGroup(
    id: string,
    patch: UpdateGroupPatch,
  ): Promise<void> {
    setGroupIntegrityError(null);
    await updateGroup(id, patch);
    await refreshLedger();
  }

  async function handleDeleteGroup(group: Group): Promise<void> {
    setGroupIntegrityError(null);
    try {
      await softDeleteGroup(group.id);
      if (!showDeletedGroups) {
        setSelectedGroupId(null);
      }
      await refreshLedger();
    } catch (error) {
      if (error instanceof RepositoryError) {
        setGroupIntegrityError(error.message);
      } else {
        setGroupIntegrityError(
          error instanceof Error ? error.message : "Unable to delete group.",
        );
      }
    }
  }

  async function handleRestoreGroup(group: Group): Promise<void> {
    setGroupIntegrityError(null);
    await restoreGroup(group.id);
    await refreshLedger();
    setSelectedGroupId(group.id);
  }

  async function handleAddGroupMember(
    groupId: string,
    memberId: string,
  ): Promise<void> {
    setGroupIntegrityError(null);
    try {
      await addMember(groupId, memberId);
      await refreshLedger();
    } catch (error) {
      setGroupIntegrityError(
        error instanceof Error ? error.message : "Unable to add member.",
      );
    }
  }

  async function handleRemoveGroupMember(
    groupId: string,
    memberId: string,
  ): Promise<void> {
    setGroupIntegrityError(null);
    try {
      await removeMember(groupId, memberId);
      await refreshLedger();
    } catch (error) {
      setGroupIntegrityError(
        error instanceof Error ? error.message : "Unable to remove member.",
      );
    }
  }

  async function handleToggleSimplify(group: Group): Promise<void> {
    setGroupIntegrityError(null);
    await updateGroup(group.id, { simplifyDebts: !group.simplifyDebts });
    await refreshLedger();
  }

  const integrityAlert = deleteBlockedFriend && (
    <div className="integrity-alert-card" role="alert">
      <div className="integrity-alert-body">
        <AlertTriangle
          size={18}
          strokeWidth={1.75}
          className="integrity-alert-icon"
          aria-hidden="true"
        />
        <p className="integrity-alert-text">
          Cannot delete <strong>{deleteBlockedFriend.name}</strong> — referenced
          by active expenses. You can archive them from new pickers instead.
        </p>
      </div>
      <button
        type="button"
        className="integrity-archive-btn"
        onClick={() => void handleArchiveInstead()}
      >
        Archive Instead
      </button>
    </div>
  );

  return (
    <div className="friends-groups-page">
      {/* Top Workspace Controls Bar */}
      <div className="workspace-controls">
        <div
          className="segmented-tabs"
          role="tablist"
          aria-label="Friends and Groups"
        >
          <button
            type="button"
            role="tab"
            id="tab-groups"
            aria-selected={activeTab === "groups"}
            aria-controls="panel-groups"
            className={
              activeTab === "groups" ? "segmented-tab is-active" : "segmented-tab"
            }
            onClick={() => setActiveTab("groups")}
          >
            Groups
          </button>
          <button
            type="button"
            role="tab"
            id="tab-friends"
            aria-selected={activeTab === "friends"}
            aria-controls="panel-friends"
            className={
              activeTab === "friends"
                ? "segmented-tab is-active"
                : "segmented-tab"
            }
            onClick={() => setActiveTab("friends")}
          >
            Friends
          </button>
        </div>

        {activeTab === "groups" ? (
          <div className="workspace-right-controls">
            <button
              type="button"
              className="btn-coral-outline"
              onClick={() => {
                setGroupIntegrityError(null);
                setEditingGroup(null);
                setGroupModalMode("create");
              }}
            >
              <Plus size={15} strokeWidth={2} />
              <span>New Group</span>
            </button>

            <div className="archive-toggle-wrap">
              <span
                id="show-deleted-groups-label"
                className="archive-toggle-label"
              >
                Show deleted groups
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={showDeletedGroups}
                aria-labelledby="show-deleted-groups-label"
                className={
                  showDeletedGroups ? "toggle-switch is-on" : "toggle-switch"
                }
                onClick={() => setShowDeletedGroups((prev) => !prev)}
              >
                <span className="toggle-thumb" />
              </button>
            </div>
          </div>
        ) : (
          <div className="workspace-right-controls">
            <button
              type="button"
              className="btn-coral-outline"
              onClick={openAddFriend}
            >
              <Plus size={15} strokeWidth={2} />
              <span>Add Friend</span>
            </button>

            <div className="archive-toggle-wrap">
              <span id="show-archived-label" className="archive-toggle-label">
                Show archived friends
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={showArchived}
                aria-labelledby="show-archived-label"
                className={showArchived ? "toggle-switch is-on" : "toggle-switch"}
                onClick={() => setShowArchived((prev) => !prev)}
              >
                <span className="toggle-thumb" />
              </button>
            </div>
          </div>
        )}
      </div>

      {activeTab === "groups" ? (
        <div
          id="panel-groups"
          role="tabpanel"
          aria-labelledby="tab-groups"
        >
          {visibleGroups.length === 0 ? (
            <section className="surface-card friends-empty-card">
              <div className="friends-empty-icon" aria-hidden="true">
                <Users size={26} strokeWidth={1.5} />
              </div>
              <h2 className="placeholder-title">No groups yet</h2>
              <p className="placeholder-copy">
                Create a group for trips, shared flats, or dining to track
                expenses together.
              </p>
              <button
                type="button"
                className="btn-primary empty-add-btn"
                onClick={() => {
                  setEditingGroup(null);
                  setGroupModalMode("create");
                }}
              >
                <Plus size={16} strokeWidth={2} />
                <span>Create First Group</span>
              </button>
            </section>
          ) : !isDesktop && selectedGroup ? (
            <GroupDetailPane
              group={selectedGroup}
              profile={profile}
              activeFriends={friends}
              allFriends={allFriends}
              groupBalances={groupBalancesMap.get(selectedGroup.id) ?? {}}
              integrityError={groupIntegrityError}
              onBack={() => {
                setSelectedGroupId(null);
                setGroupIntegrityError(null);
              }}
              onAddExpense={() => onAddExpense(selectedGroup.id)}
              onSettleUp={
                onSettleGroup
                  ? () => onSettleGroup(selectedGroup.id)
                  : undefined
              }
              onEdit={(g) => {
                setEditingGroup(g);
                setGroupModalMode("edit");
              }}
              onDelete={(g) => void handleDeleteGroup(g)}
              onRestore={(g) => void handleRestoreGroup(g)}
              onAddMember={handleAddGroupMember}
              onRemoveMember={handleRemoveGroupMember}
              onToggleSimplify={handleToggleSimplify}
            />
          ) : (
            <div className="groups-master-detail">
              <div className="groups-master-column">
                {visibleGroups.map((group) => (
                  <GroupCard
                    key={group.id}
                    group={group}
                    groupBalances={groupBalancesMap.get(group.id) ?? {}}
                    isSelected={selectedGroup?.id === group.id}
                    onSelect={(g) => {
                      setGroupIntegrityError(null);
                      setSelectedGroupId(g.id);
                    }}
                    onRestore={(g) => void handleRestoreGroup(g)}
                  />
                ))}
              </div>

              {isDesktop && selectedGroup && (
                <div className="groups-detail-column">
                  <GroupDetailPane
                    group={selectedGroup}
                    profile={profile}
                    activeFriends={friends}
                    allFriends={allFriends}
                    groupBalances={groupBalancesMap.get(selectedGroup.id) ?? {}}
                    integrityError={groupIntegrityError}
                    onAddExpense={() => onAddExpense(selectedGroup.id)}
                    onSettleUp={
                      onSettleGroup
                        ? () => onSettleGroup(selectedGroup.id)
                        : undefined
                    }
                    onEdit={(g) => {
                      setEditingGroup(g);
                      setGroupModalMode("edit");
                    }}
                    onDelete={(g) => void handleDeleteGroup(g)}
                    onRestore={(g) => void handleRestoreGroup(g)}
                    onAddMember={handleAddGroupMember}
                    onRemoveMember={handleRemoveGroupMember}
                    onToggleSimplify={handleToggleSimplify}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div
          id="panel-friends"
          role="tabpanel"
          aria-labelledby="tab-friends"
          className="friends-split-layout"
        >
          {/* Left Column: Friend Cards */}
          <div className="friends-list-column">
            {!isDesktop && integrityAlert}
            {actionError && (
              <p className="form-error" role="alert">
                {actionError}
              </p>
            )}

            {visibleFriends.length === 0 ? (
              <section className="surface-card friends-empty-card">
                <div className="friends-empty-icon" aria-hidden="true">
                  <Users size={26} strokeWidth={1.5} />
                </div>
                <h2 className="placeholder-title">No friends added yet</h2>
                <p className="placeholder-copy">
                  Add friends to split 1-to-1 expenses or include them in trips
                  and flats.
                </p>
                <button
                  type="button"
                  className="btn-primary empty-add-btn"
                  onClick={openAddFriend}
                >
                  <Plus size={16} strokeWidth={2} />
                  <span>Add First Friend</span>
                </button>
              </section>
            ) : (
              <div className="friends-cards-container">
                {visibleFriends.map((friend) => (
                  <FriendCard
                    key={friend.id}
                    friend={friend}
                    balancesByCurrency={
                      crossGroupSummary.friendBalances[friend.id]
                    }
                    isSelected={isDesktop && editingFriend?.id === friend.id}
                    onEdit={openEditFriend}
                    onToggleArchive={(f) => void handleToggleArchive(f)}
                    onDelete={(f) => void handleDeleteFriend(f)}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Right Column: Desktop Inspector */}
          {isDesktop && (
            <aside
              className="friends-inspector-column"
              aria-label="Friend inspector"
            >
              <section className="surface-card inspector-card">
                <h2 className="card-heading">
                  {editingFriend ? "Edit Friend" : "Add Friend"}
                </h2>
                <FriendForm
                  mode={editingFriend ? "edit" : "create"}
                  editingFriend={editingFriend}
                  draft={friendDraft}
                  onDraftChange={setFriendDraft}
                  isSubmitting={isFriendSaving}
                  onCreate={handleCreateFriend}
                  onUpdate={handleUpdateFriend}
                  onCancel={editingFriend ? cancelFriendEdit : undefined}
                />
              </section>

              {integrityAlert}
            </aside>
          )}
        </div>
      )}

      {/* Mobile Add / Edit Friend Modal */}
      {!isDesktop && mobileModalMode !== null && (
        <FriendFormModal
          mode={editingFriend ? "edit" : "create"}
          editingFriend={editingFriend}
          draft={friendDraft}
          onDraftChange={setFriendDraft}
          isSubmitting={isFriendSaving}
          onCreate={handleCreateFriend}
          onUpdate={handleUpdateFriend}
          onClose={() => {
            setMobileModalMode(null);
            cancelFriendEdit();
          }}
        />
      )}

      {/* Create / Edit Group Modal */}
      {groupModalMode !== null && (
        <GroupFormModal
          mode={groupModalMode}
          editingGroup={editingGroup}
          profile={profile}
          activeFriends={friends}
          onCreate={handleCreateGroup}
          onUpdate={handleUpdateGroup}
          onSwitchToFriends={() => setActiveTab("friends")}
          onClose={() => {
            setGroupModalMode(null);
            setEditingGroup(null);
          }}
        />
      )}
    </div>
  );
}
