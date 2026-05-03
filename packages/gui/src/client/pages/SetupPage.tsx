import { useState, type SyntheticEvent } from "react";
import { useNavigate } from "react-router";
import { Center, Paper, Title, Text, TextInput, PasswordInput, Button, Stack, Alert, } from "@mantine/core";
import { IconAlertCircle } from "@tabler/icons-react";
import { useAppDispatch, useAppSelector } from "../store/hooks.js";
import { register, selectAuthError, clearAuthError } from "../store/slices/authSlice.js";

export default function SetupPage() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const authError = useAppSelector(selectAuthError);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLocalError(null);
    void dispatch(clearAuthError());

    if (!username.trim()) {
      setLocalError("Username is required");
      return;
    }
    if (password.length < 8) {
      setLocalError("Password must be at least 8 characters");
      return;
    }
    if (password !== confirm) {
      setLocalError("Passwords do not match");
      return;
    }

    setSubmitting(true);
    const result = await dispatch(register({ username, password }));
    setSubmitting(false);

    if (register.fulfilled.match(result)) {
      void navigate("/home", { replace: true });
    }
  };

  const error = localError ?? authError;

  return (
    <Center h="100vh" className="auth-bg">
      <Paper shadow="xl" radius="lg" p="xl" w={420} style={{ border: "1px solid rgba(0,0,0,0.06)" }}>
        <Stack gap="lg">
          <Stack gap={4} align="center">
            <img src="/logo.png" alt="Edval Canvas Bridge logo" style={{ height: 72, width: "auto", marginBottom: 4 }} />
            <Title order={2}>Welcome to Edval Canvas Bridge</Title>
            <Text c="dimmed" size="sm">
              Create your admin account to get started.
            </Text>
          </Stack>

          {error !== null && (
            <Alert icon={<IconAlertCircle size={16} />} color="red" variant="light">
              {error}
            </Alert>
          )}

          <form onSubmit={(e) => { void handleSubmit(e); }}>
            <Stack gap="sm">
              <TextInput
                label="Username"
                placeholder="admin"
                value={username}
                onChange={(e) => { setUsername(e.currentTarget.value); }}
                required
                autoFocus
              />
              <PasswordInput
                label="Password"
                placeholder="Min. 8 characters"
                value={password}
                onChange={(e) => { setPassword(e.currentTarget.value); }}
                required
              />
              <PasswordInput
                label="Confirm password"
                placeholder="Repeat your password"
                value={confirm}
                onChange={(e) => { setConfirm(e.currentTarget.value); }}
                required
              />
              <Button type="submit" loading={submitting} fullWidth mt="xs">
                Create admin account
              </Button>
            </Stack>
          </form>
        </Stack>
      </Paper>
    </Center>
  );
}
