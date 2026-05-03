import { useState, useEffect, type SyntheticEvent } from "react";
import { useNavigate } from "react-router";
import { Center, Paper, Title, Text, TextInput, PasswordInput, Button, Stack, Alert, } from "@mantine/core";
import { IconAlertCircle } from "@tabler/icons-react";
import { useAppDispatch, useAppSelector } from "../store/hooks.js";
import { login, selectAuthError, clearAuthError, selectUser } from "../store/slices/authSlice.js";

export default function LoginPage() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const authError = useAppSelector(selectAuthError);
  const user = useAppSelector(selectUser);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Already logged in — redirect
  useEffect(() => {
    if (user) void navigate("/home", { replace: true });
  }, [user, navigate]);

  const handleSubmit = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    void dispatch(clearAuthError());

    setSubmitting(true);
    const result = await dispatch(login({ username, password }));
    setSubmitting(false);

    if (login.fulfilled.match(result)) {
      void navigate("/home", { replace: true });
    }
  };

  return (
    <Center h="100vh" className="auth-bg">
      <Paper shadow="xl" radius="lg" p="xl" w={400} style={{ border: "1px solid rgba(0,0,0,0.06)" }}>
        <Stack gap="lg">
          <Stack gap={4} align="center">
            <img src="/logo.png" alt="Edval Canvas Bridge logo" style={{ height: 72, width: "auto", marginBottom: 4 }} />
            <Title order={2}>Sign in</Title>
            <Text c="dimmed" size="sm" className="brand-gradient" fw={500}>Edval Canvas Bridge</Text>
          </Stack>

          {authError !== null && (
            <Alert icon={<IconAlertCircle size={16} />} color="red" variant="light">
              {authError}
            </Alert>
          )}

          <form onSubmit={(e) => { void handleSubmit(e); }}>
            <Stack gap="sm">
              <TextInput
                label="Username"
                placeholder="Your username"
                value={username}
                onChange={(e) => { setUsername(e.currentTarget.value); }}
                required
                autoFocus
              />
              <PasswordInput
                label="Password"
                placeholder="Your password"
                value={password}
                onChange={(e) => { setPassword(e.currentTarget.value); }}
                required
              />
              <Button type="submit" loading={submitting} fullWidth mt="xs">
                Sign in
              </Button>
            </Stack>
          </form>
        </Stack>
      </Paper>
    </Center>
  );
}
