import { useEffect, useState, type SyntheticEvent } from "react";
import { Title, Group, Button, Table, Badge, ActionIcon, Modal, TextInput, PasswordInput, Select, Stack, Text, Alert, Loader, Center, ThemeIcon, } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import { IconUsers, IconPencil, IconTrash, IconPlus, IconAlertCircle, IconAlertTriangle } from "@tabler/icons-react";
import { useAppDispatch, useAppSelector } from "../store/hooks.js";
import { fetchUsers, createUser, updateUser, deleteUser, clearUsersError, selectUsers, selectUsersLoading, selectUsersError, type SafeUser, } from "../store/slices/usersSlice.js";
import { selectUser } from "../store/slices/authSlice.js";
import type { UserGroup } from "../store/slices/authSlice.js";

// ── User Form Modal ────────────────────────────────────────────────────────────

interface UserFormProps {
  opened: boolean;
  onClose: () => void;
  editTarget: SafeUser | null;
}

// Inner form — remounted via key when editTarget changes so state initialises fresh
function UserFormInner({ opened, onClose, editTarget }: UserFormProps) {
  const dispatch = useAppDispatch();
  const currentUser = useAppSelector(selectUser);
  const isEdit = editTarget !== null;
  const isSelf = isEdit && editTarget.id === currentUser?.id;

  const [username, setUsername] = useState(editTarget?.username ?? "");
  const [password, setPassword] = useState("");
  const [group, setGroup] = useState<UserGroup>(editTarget?.group ?? "standard");
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLocalError(null);

    if (!isEdit && password.length < 8) {
      setLocalError("Password must be at least 8 characters");
      return;
    }
    if (isEdit && password.length > 0 && password.length < 8) {
      setLocalError("New password must be at least 8 characters");
      return;
    }

    setSubmitting(true);
    let result;

    if (isEdit) {
      const payload: Parameters<typeof updateUser>[0] = { id: editTarget.id };
      if (username !== editTarget.username) payload.username = username;
      if (group !== editTarget.group) payload.group = group;
      if (password) payload.password = password;
      result = await dispatch(updateUser(payload));
    } else {
      result = await dispatch(createUser({ username, password, group }));
    }

    setSubmitting(false);

    if (createUser.fulfilled.match(result) || updateUser.fulfilled.match(result)) {
      notifications.show({ color: "green", message: isEdit ? "User updated" : "User created" });
      onClose();
    } else {
      setLocalError((result.payload as string | undefined) ?? "Something went wrong");
    }
  };

  return (
    <Modal opened={opened} onClose={onClose} title={isEdit ? "Edit user" : "Create user"} centered>
      <form onSubmit={(e) => { void handleSubmit(e); }}>
        <Stack gap="sm">
          {localError !== null && (
            <Alert icon={<IconAlertCircle size={16} />} color="red" variant="light">
              {localError}
            </Alert>
          )}
          <TextInput
            label="Username"
            value={username}
            onChange={(e) => { setUsername(e.currentTarget.value); }}
            required
            autoFocus
          />
          <PasswordInput
            label={isEdit ? "New password (leave blank to keep current)" : "Password"}
            placeholder="Min. 8 characters"
            value={password}
            onChange={(e) => { setPassword(e.currentTarget.value); }}
            required={!isEdit}
          />
          <Select
            label="Role"
            description={isSelf ? "You cannot change your own role" : undefined}
            data={[
              { value: "admin", label: "Admin" },
              { value: "standard", label: "Standard" },
            ]}
            value={group}
            onChange={(v) => { setGroup((v ?? "standard") as UserGroup); }}
            allowDeselect={false}
            disabled={isSelf}
          />
          <Group justify="flex-end" mt="xs">
            <Button variant="default" onClick={onClose}>Cancel</Button>
            <Button type="submit" loading={submitting}>
              {isEdit ? "Save changes" : "Create"}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

// Wrapper passes a key so the inner form fully remounts on each open/editTarget change
function UserFormModal(props: UserFormProps) {
  const key = props.editTarget !== null ? `edit-${props.editTarget.id.toString()}` : "create";
  return <UserFormInner key={props.opened ? key : "closed"} {...props} />;
}

// ── Delete Confirmation Modal ──────────────────────────────────────────────────

interface DeleteModalProps {
  target: SafeUser | null;
  totalUsers: number;
  isSelf: boolean;
  onClose: () => void;
}

function DeleteModalInner({ target, totalUsers, isSelf, onClose }: DeleteModalProps) {
  const dispatch = useAppDispatch();
  const [deleting, setDeleting] = useState(false);
  // State initialises fresh on every remount (key-based reset, no useEffect needed)
  const [confirmation, setConfirmation] = useState("");

  const isLastUser = totalUsers === 1;
  const requiresConfirmation = isLastUser;
  const confirmPhrase = "DELETE";
  const confirmed = !requiresConfirmation || confirmation === confirmPhrase;

  const handleDelete = async () => {
    if (!target || !confirmed) return;
    setDeleting(true);
    const result = await dispatch(deleteUser(target.id));
    setDeleting(false);

    if (deleteUser.fulfilled.match(result)) {
      notifications.show({ color: "red", message: "User deleted" });
      onClose();
    }
  };

  return (
    <Modal
      opened={target !== null}
      onClose={onClose}
      title={
        <Group gap="xs">
          <ThemeIcon color="red" variant="light" size="sm">
            <IconAlertTriangle size={14} />
          </ThemeIcon>
          <Text fw={600}>{isLastUser ? "Critical: Delete last user" : "Delete user"}</Text>
        </Group>
      }
      centered
      size="sm"
    >
      <Stack gap="md">
        {isLastUser && (
          <Alert
            icon={<IconAlertTriangle size={16} />}
            color="red"
            variant="filled"
            title="Security risk — app will revert to setup mode"
          >
            Deleting the last user will remove all authentication from the system.
            Anyone who can reach this application will be able to create a new admin
            account without any credentials. Only proceed if you fully understand the
            consequences and have secured access at the network level.
          </Alert>
        )}

        {isSelf && !isLastUser && (
          <Alert
            icon={<IconAlertCircle size={16} />}
            color="orange"
            variant="light"
            title="You are deleting your own account"
          >
            You will be immediately logged out and will not be able to sign back in.
          </Alert>
        )}

        <Text size="sm">
          Are you sure you want to permanently delete{" "}
          <Text component="span" fw={700}>{target?.username}</Text>?
          This action cannot be undone.
        </Text>

        {requiresConfirmation && (
          <TextInput
            label={
              <Text size="sm">
                Type <Text component="span" fw={700} c="red">{confirmPhrase}</Text> to confirm
              </Text>
            }
            placeholder={confirmPhrase}
            value={confirmation}
            onChange={(e) => { setConfirmation(e.currentTarget.value); }}
            data-autofocus
          />
        )}

        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>Cancel</Button>
          <Button
            color="red"
            loading={deleting}
            disabled={!confirmed}
            onClick={() => { void handleDelete(); }}
          >
            Delete
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

// Wrapper forces remount (and therefore state reset) whenever target changes
function DeleteModal(props: DeleteModalProps) {
  return (
    <DeleteModalInner
      key={props.target !== null ? props.target.id.toString() : "none"}
      {...props}
    />
  );
}

// ── UsersPage ──────────────────────────────────────────────────────────────────

export default function UsersPage() {
  const dispatch = useAppDispatch();
  const users = useAppSelector(selectUsers);
  const loading = useAppSelector(selectUsersLoading);
  const error = useAppSelector(selectUsersError);
  const currentUser = useAppSelector(selectUser);

  const [createOpened, { open: openCreate, close: closeCreate }] = useDisclosure(false);
  const [editTarget, setEditTarget] = useState<SafeUser | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SafeUser | null>(null);

  useEffect(() => {
    void dispatch(fetchUsers());
    return () => { void dispatch(clearUsersError()); };
  }, [dispatch]);

  const rows = users.map((u) => (
    <Table.Tr key={u.id}>
      <Table.Td>{u.username}</Table.Td>
      <Table.Td>
        <Badge color={u.group === "admin" ? "blue" : "gray"} variant="light">
          {u.group}
        </Badge>
      </Table.Td>
      <Table.Td>
        <Group gap="xs">
          <ActionIcon
            variant="subtle"
            onClick={() => { setEditTarget(u); }}
            aria-label={`Edit ${u.username}`}
          >
            <IconPencil size={16} />
          </ActionIcon>
          <ActionIcon
            variant="subtle"
            color="red"
            onClick={() => { setDeleteTarget(u); }}
            aria-label={`Delete ${u.username}`}
          >
            <IconTrash size={16} />
          </ActionIcon>
        </Group>
      </Table.Td>
    </Table.Tr>
  ));

  return (
    <>
      <Stack gap="lg">
        <Group justify="space-between">
          <Group gap="sm">
            <ThemeIcon color="blue" variant="light" size="lg" radius="md">
              <IconUsers size={20} />
            </ThemeIcon>
            <Stack gap={2}>
              <Title order={2}>Users</Title>
              <Text size="sm" c="dimmed">
                Manage GUI accounts and access roles.
              </Text>
            </Stack>
          </Group>
          <Button leftSection={<IconPlus size={16} />} onClick={openCreate}>
            Add user
          </Button>
        </Group>

        {error !== null && (
          <Alert icon={<IconAlertCircle size={16} />} color="red" variant="light">
            {error}
          </Alert>
        )}

        {loading ? (
          <Center py="xl"><Loader /></Center>
        ) : (
          <Table striped highlightOnHover withTableBorder>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Username</Table.Th>
                <Table.Th>Role</Table.Th>
                <Table.Th>Actions</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rows.length > 0 ? rows : (
                <Table.Tr>
                  <Table.Td colSpan={3}>
                    <Text c="dimmed" ta="center" py="md">No users found.</Text>
                  </Table.Td>
                </Table.Tr>
              )}
            </Table.Tbody>
          </Table>
        )}
      </Stack>

      <UserFormModal
        opened={createOpened || editTarget !== null}
        onClose={() => { closeCreate(); setEditTarget(null); }}
        editTarget={editTarget}
      />
      <DeleteModal
        target={deleteTarget}
        totalUsers={users.length}
        isSelf={deleteTarget?.id === currentUser?.id}
        onClose={() => { setDeleteTarget(null); }}
      />
    </>
  );
}
