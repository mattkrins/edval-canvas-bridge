import { useState, type SyntheticEvent, type ReactElement } from "react";
import { useNavigate } from "react-router";
import { Button, Container, Group, TextInput, Title, Alert } from "@mantine/core";
import { useAppDispatch, useAppSelector } from "../store/hooks.js";
import { saveConfigPath, selectSettingsLoading, selectSettingsError } from "../store/slices/settingsSlice.js";

export default function SetupConfigPathPage(): ReactElement {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const loading = useAppSelector(selectSettingsLoading);
  const error = useAppSelector(selectSettingsError);
  const [path, setPath] = useState("");

  const handleSubmit = (e: SyntheticEvent<HTMLFormElement>): void => {
    e.preventDefault();

    if (!path.trim()) {
      return;
    }

    // Fire async operation without awaiting in the handler
    void ((async (): Promise<void> => {
      const result = await dispatch(saveConfigPath(path.trim()));
      if (result.meta.requestStatus === "fulfilled") {
        void navigate("/home", { replace: true });
      }
    })());
  };

  return (
    <Container size="xs" py={80}>
      <Title order={1} ta="center" mb={12}>
        Setup Config Path
      </Title>
      <p style={{ textAlign: "center", color: "#666", marginBottom: 24 }}>
        Please specify the path to your config file. The file must exist and contain the required configuration sections.
      </p>

      {error && (
        <Alert color="red" title="Setup Error" mb={16}>
          {error}
        </Alert>
      )}

      <form onSubmit={handleSubmit}>
        <TextInput
          label="Config File Path"
          placeholder="/path/to/config.json"
          value={path}
          onChange={(e): void => {
            setPath(e.currentTarget.value);
          }}
          required
          disabled={loading}
          mb={24}
        />

        <Group justify="center">
          <Button type="submit" loading={loading} fullWidth>
            Set Config Path
          </Button>
        </Group>
      </form>
    </Container>
  );
}
