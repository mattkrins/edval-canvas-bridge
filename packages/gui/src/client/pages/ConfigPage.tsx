import { useEffect, useState, type ReactNode } from "react";
import { Title, Text, Paper, Stack, Group, Button, TextInput, PasswordInput, NumberInput, TagsInput, Divider, Alert, Loader, Center, SimpleGrid, Modal, Table, ActionIcon, Checkbox, Combobox, useCombobox, Accordion, Code, List, Badge, ThemeIcon, } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconSettings, IconAlertCircle, IconDeviceFloppy, IconEdit, IconTrash, IconPlus, IconRefresh, IconAdjustments } from "@tabler/icons-react";
import { useBlocker, useNavigate } from "react-router";
import { useAppDispatch, useAppSelector } from "../store/hooks.js";
import { fetchConfig, saveConfig, selectConfig, selectConfigLoading, selectConfigSaving, selectConfigError, clearConfigError, } from "../store/slices/configSlice.js";
import { selectConfigPath, clearSettingsError, } from "../store/slices/settingsSlice.js";
import { hasIgnoreValidationErrors, validateIgnoreEntries, validateIgnoreEntry, validateTemplateFields, type HandlebarsValidationResult, type IgnoreCategory, type TemplateContext } from "../lib/handlebarsValidation.js";
import type { EdvalToCanvasConfig } from '@mattkrins/edval-canvas-contracts';
import cronstrue from 'cronstrue';

// ── Section wrapper ────────────────────────────────────────────────────────────

interface SectionProps {
  title: string;
  description?: string;
  children: ReactNode;
}

function Section({ title, description, children }: SectionProps) {
  return (
    <Paper withBorder p="lg" radius="md">
      <Stack gap="sm">
        <div>
          <Text fw={600} size="sm">{title}</Text>
          {description !== undefined && (
            <Text size="xs" c="dimmed">{description}</Text>
          )}
        </div>
        <Divider />
        {children}
      </Stack>
    </Paper>
  );
}

// ── Cron expression input with live validation + description ──────────────────

const CRON_PRESETS = [
  { label: "Every day at midnight",     value: "0 0 * * *"    },
  { label: "Every day at 6:00 AM",      value: "0 6 * * *"    },
  { label: "Every day at 8:00 AM",      value: "0 8 * * *"    },
  { label: "Every weekday at 6:00 AM",  value: "0 6 * * 1-5"  },
  { label: "Every weekday at 8:00 AM",  value: "0 8 * * 1-5"  },
  { label: "Every hour",                value: "0 * * * *"    },
  { label: "Every 6 hours",             value: "0 */6 * * *"  },
  { label: "Every Sunday at midnight",  value: "0 0 * * 0"    },
];

function describeCron(expr: string | undefined): { valid: boolean; description?: string } {
  if (!expr) return { valid: true };
  try {
    return { valid: true, description: cronstrue.toString(expr, { throwExceptionOnParseError: true }) };
  } catch {
    return { valid: false };
  }
}

interface CronInputProps {
  value: string | undefined;
  onChange: (v: string | undefined) => void;
}

function CronInput({ value, onChange }: CronInputProps) {
  const { valid, description } = describeCron(value);
  const combobox = useCombobox();

  return (
    <Stack gap={4}>
      <Combobox
        store={combobox}
        onOptionSubmit={(val) => {
          onChange(val);
          combobox.closeDropdown();
        }}
      >
        <Combobox.Target>
          <TextInput
            label="Cron expression"
            placeholder="e.g. 0 6 * * * or select a preset…"
            value={value ?? ""}
            onChange={(e) => {
              const v = e.currentTarget.value;
              onChange(v === "" ? undefined : v);
            }}
            onFocus={() => { combobox.openDropdown(); }}
            onBlur={() => { combobox.closeDropdown(); }}
            description="Standard 5-field cron syntax. Uses the server local timezone."
            styles={{ input: { fontFamily: "monospace" } }}
            error={value && !valid ? "Invalid cron expression" : undefined}
          />
        </Combobox.Target>
        <Combobox.Dropdown>
          <Combobox.Options>
            {CRON_PRESETS.map((preset) => (
              <Combobox.Option key={preset.value} value={preset.value}>
                <Group justify="space-between" gap="xl">
                  <Text size="sm">{preset.label}</Text>
                  <Text size="xs" c="dimmed" ff="monospace">{preset.value}</Text>
                </Group>
              </Combobox.Option>
            ))}
          </Combobox.Options>
        </Combobox.Dropdown>
      </Combobox>
      {valid && description && (
        <Text size="xs" c="blue" fw={500}>{description}</Text>
      )}
    </Stack>
  );
}

// Handlebars quick reference for template fields.
const HANDLEBARS_EXAMPLES = [
  "{{course}}",
  "{{#if subject}}{{subject}}{{else}}{{course_id}}{{/if}}",
  '{{#iff course_id "==" "MATH_25"}}true{{/iff}}',
  '{{#if (find course "_")}}...{{/if}}',
] as const;

function CodeList({ items }: { items: readonly string[] }) {
  return (
    <List size="xs" spacing={4}>
      {items.map((item) => (
        <List.Item key={item}>
          <Code>{item}</Code>
        </List.Item>
      ))}
    </List>
  );
}

function HandlebarsQuickReference() {
  return (
    <Accordion>
      <Accordion.Item value="handlebars-reference">
        <Accordion.Control>
          <Text size="sm" fw={500}>Handlebars quick reference</Text>
        </Accordion.Control>
        <Accordion.Panel>
          <Stack gap="sm">
            <Text size="xs" c="dimmed">
              Use these templates to build Canvas IDs and names. Ignore expressions use the same syntax and must render <Code>true</Code> to skip a record.
            </Text>

            <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
              <Stack gap={6}>
                <Text size="xs" fw={600}>Examples</Text>
                <CodeList items={HANDLEBARS_EXAMPLES} />
              </Stack>

              <Stack gap={6}>
                <Text size="xs" fw={600}>Custom helpers</Text>
                <List size="xs" spacing={4}>
                  <List.Item><Code>find haystack needle</Code> checks whether text contains a value.</List.Item>
                  <List.Item><Code>iff left operator right</Code> supports <Code>==</Code>, <Code>===</Code>, <Code>!=</Code>, <Code>!==</Code>, <Code>&lt;</Code>, <Code>&lt;=</Code>, <Code>&gt;</Code>, <Code>&gt;=</Code>, <Code>&amp;&amp;</Code>, and <Code>||</Code>.</List.Item>
                </List>
              </Stack>
            </SimpleGrid>

            <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="md">
              <Stack gap={6}>
                <Text size="xs" fw={600}>Global variables</Text>
                <CodeList items={["year_number", "year_digit", "rotation"]} />
              </Stack>
              <Stack gap={6}>
                <Text size="xs" fw={600}>Edval section variables</Text>
                <CodeList items={["year", "code", "subject", "course", "classId", "classtype", "rotationBits", "teacher"]} />
              </Stack>
              <Stack gap={6}>
                <Text size="xs" fw={600}>Generated variables</Text>
                <CodeList items={["course_id", "section_id", "course_short_name", "course_long_name", "section_name"]} />
              </Stack>
            </SimpleGrid>
          </Stack>
        </Accordion.Panel>
      </Accordion.Item>
    </Accordion>
  );
}

function formatSampleOutput(output: string): string {
  return output === "" ? "(empty)" : output;
}

function SampleDescription({ validation, label = "Sample" }: { validation: HandlebarsValidationResult; label?: string }) {
  if (!validation.valid) return null;
  return (
    <Text component="span" size="xs" c="dimmed">
      {label}: <Code>{formatSampleOutput(validation.output)}</Code>
    </Text>
  );
}

interface TemplateInputProps {
  label: string;
  placeholder: string;
  value: string;
  validation: HandlebarsValidationResult;
  onChange: (value: string) => void;
}

function TemplateInput({ label, placeholder, value, validation, onChange }: TemplateInputProps) {
  return (
    <TextInput
      label={label}
      placeholder={placeholder}
      value={value}
      onChange={(e) => { onChange(e.currentTarget.value); }}
      description={validation.valid ? <SampleDescription validation={validation} /> : undefined}
      error={!validation.valid ? validation.error : undefined}
      styles={{ input: { fontFamily: "monospace" } }}
    />
  );
}

function configsEqual(a: EdvalToCanvasConfig, b: EdvalToCanvasConfig): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

// IgnoreEntryModal - add/edit ignore entries.
interface IgnoreEntryModalProps {
  opened: boolean;
  onClose: () => void;
  onSave: (entry: string) => void;
  initialEntry: string | undefined;
  category: IgnoreCategory;
  sampleContext: TemplateContext;
}

function IgnoreEntryModal({ opened, onClose, onSave, initialEntry, category, sampleContext }: IgnoreEntryModalProps) {
  const [entry, setEntry] = useState(initialEntry ?? "");
  const hasEntry = entry.trim() !== "";
  const validation = validateIgnoreEntry(category, entry, sampleContext);

  const handleSave = () => {
    if (hasEntry && validation.valid) {
      onSave(entry.trim());
      setEntry("");
      onClose();
    }
  };

  return (
    <Modal opened={opened} onClose={onClose} title={`${initialEntry ? "Edit" : "Add"} ${category}`}>
      <Stack gap="md">
        <TextInput
          label={`${category.charAt(0).toUpperCase() + category.slice(1)} entry`}
          placeholder="e.g., pattern or ID to ignore"
          value={entry}
          onChange={(e) => { setEntry(e.currentTarget.value); }}
          description={hasEntry && validation.valid ? <SampleDescription validation={validation} label="Sample result" /> : "Supports Handlebars expressions"}
          error={hasEntry && !validation.valid ? validation.error : undefined}
          autoFocus
        />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={!hasEntry || !validation.valid}>
            {initialEntry ? "Update" : "Add"}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

// ── IgnoreListSection — display and manage ignore entries ──────────────────────

interface IgnoreListSectionProps {
  category: IgnoreCategory;
  entries: string[];
  validations: HandlebarsValidationResult[];
  sampleContext: TemplateContext;
  onAdd: (entry: string) => void;
  onDelete: (index: number) => void;
  onUpdate: (index: number, entry: string) => void;
}

function IgnoreListSection({ category, entries, validations, sampleContext, onAdd, onDelete, onUpdate }: IgnoreListSectionProps) {
  const [modalOpened, setModalOpened] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);

  const handleSave = (entry: string) => {
    if (editingIndex !== null) {
      onUpdate(editingIndex, entry);
      setEditingIndex(null);
    } else {
      onAdd(entry);
    }
    setModalOpened(false);
  };

  const handleEdit = (index: number) => {
    setEditingIndex(index);
    setModalOpened(true);
  };

  return (
    <Stack gap="md">
      <Group justify="space-between">
        <Text fw={500} size="sm">
          {category.charAt(0).toUpperCase() + category.slice(1)}
        </Text>
        <Button
          size="xs"
          variant="light"
          leftSection={<IconPlus size={14} />}
          onClick={() => { setEditingIndex(null); setModalOpened(true); }}
        >
          Add
        </Button>
      </Group>

      {entries.length === 0 ? (
        <Text size="sm" c="dimmed">
          No entries
        </Text>
      ) : (
        <Table striped highlightOnHover>
          <Table.Tbody>
            {entries.map((entry, idx) => (
              <Table.Tr key={`${category}-${String(idx)}`}>
                <Table.Td style={{ flex: 1 }}>
                  <Stack gap={2}>
                    <Text size="sm" ff="monospace">{entry}</Text>
                    {validations[idx] && !validations[idx].valid && (
                      <Text size="xs" c="red">{validations[idx].error}</Text>
                    )}
                  </Stack>
                </Table.Td>
                <Table.Td style={{ width: 80 }}>
                  <Group gap={4} justify="flex-end">
                    <ActionIcon
                      size="xs"
                      variant="subtle"
                      color="blue"
                      onClick={() => { handleEdit(idx); }}
                      title="Edit"
                    >
                      <IconEdit size={14} />
                    </ActionIcon>
                    <ActionIcon
                      size="xs"
                      variant="subtle"
                      color="red"
                      onClick={() => { onDelete(idx); }}
                      title="Delete"
                    >
                      <IconTrash size={14} />
                    </ActionIcon>
                  </Group>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}

      <IgnoreEntryModal
        key={`${String(modalOpened)}-${String(editingIndex ?? "add")}`}
        opened={modalOpened}
        onClose={() => { setModalOpened(false); }}
        onSave={handleSave}
        initialEntry={editingIndex !== null ? entries[editingIndex] : undefined}
        category={category}
        sampleContext={sampleContext}
      />
    </Stack>
  );
}

// ── ConfigForm — rendered only once savedConfig is available ───────────────────
// Initialises local draft from props so no useEffect state-setter is needed.

interface ConfigFormProps {
  initialConfig: EdvalToCanvasConfig;
  saving: boolean;
  error: string | null;
  onSave: (draft: EdvalToCanvasConfig) => void;
  configpath: string | null;
  onNavigateSettings: () => void;
}

function ConfigForm({ initialConfig, saving, error, onSave, configpath, onNavigateSettings }: ConfigFormProps) {
  const [draft, setDraft] = useState<EdvalToCanvasConfig>(() => JSON.parse(JSON.stringify(initialConfig)) as EdvalToCanvasConfig);
  const templateValidation = validateTemplateFields(draft.template);
  const ignoreValidation = validateIgnoreEntries(draft.ignore, templateValidation.sectionContext);
  const hasHandlebarsErrors = templateValidation.hasErrors || hasIgnoreValidationErrors(ignoreValidation);
  const hasUnsavedChanges = !configsEqual(draft, initialConfig);
  const blocker = useBlocker(hasUnsavedChanges);

  useEffect(() => {
    if (!hasUnsavedChanges) return;

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      (event as unknown as { returnValue: string }).returnValue = "";
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [hasUnsavedChanges]);

  function setCanvas<K extends keyof EdvalToCanvasConfig["canvas"]>(k: K, v: EdvalToCanvasConfig["canvas"][K]) {
    setDraft((p) => ({ ...p, canvas: { ...p.canvas, [k]: v } }));
  }
  function setPaths<K extends keyof EdvalToCanvasConfig["paths"]>(k: K, v: EdvalToCanvasConfig["paths"][K]) {
    setDraft((p) => ({ ...p, paths: { ...p.paths, [k]: v } }));
  }
  function setTemplate<K extends keyof EdvalToCanvasConfig["template"]>(k: K, v: EdvalToCanvasConfig["template"][K]) {
    setDraft((p) => ({ ...p, template: { ...p.template, [k]: v } }));
  }
  function setIgnore<K extends keyof EdvalToCanvasConfig["ignore"]>(k: K, v: EdvalToCanvasConfig["ignore"][K]) {
    setDraft((p) => ({ ...p, ignore: { ...p.ignore, [k]: v } }));
  }
  function setAutoenroll<K extends keyof EdvalToCanvasConfig["autoenroll"]>(k: K, v: EdvalToCanvasConfig["autoenroll"][K]) {
    setDraft((p) => ({ ...p, autoenroll: { ...p.autoenroll, [k]: v } }));
  }
  function setCleanup<K extends keyof EdvalToCanvasConfig["cleanup"]>(k: K, v: EdvalToCanvasConfig["cleanup"][K]) {
    setDraft((p) => ({ ...p, cleanup: { ...p.cleanup, [k]: v } }));
  }
  function setSchedule<K extends keyof NonNullable<EdvalToCanvasConfig["schedule"]>>(k: K, v: NonNullable<EdvalToCanvasConfig["schedule"]>[K]) {
    setDraft((p) => ({ ...p, schedule: { ...p.schedule, [k]: v } }));
  }

  const handleReset = () => {
    setDraft(JSON.parse(JSON.stringify(initialConfig)) as EdvalToCanvasConfig);
  };

  const setYear = (year: number | undefined) => {
    setDraft((p) => ({ ...p, year } as EdvalToCanvasConfig));
  };

  const handleSaveClick = () => {
    if (hasHandlebarsErrors) {
      notifications.show({ color: "red", message: "Fix Handlebars template errors before saving." });
      return;
    }
    onSave(draft);
  };

  return (
    <>
      <Modal
        opened={blocker.state === "blocked"}
        onClose={() => { blocker.reset?.(); }}
        title="Leave without saving?"
        centered
      >
        <Stack gap="md">
          <Text size="sm">
            You have unsaved config changes. If you leave this page, those changes will be discarded.
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => { blocker.reset?.(); }}>
              Stay
            </Button>
            <Button color="red" onClick={() => { blocker.proceed?.(); }}>
              Leave
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Stack gap="lg">
      <Group justify="space-between" align="flex-start">
        <div>
          <Group gap="sm">
            <ThemeIcon color="blue" variant="light" size="lg" radius="md">
              <IconSettings size={20} />
            </ThemeIcon>
            <Stack gap={2}>
              <Title order={2}>Sync Config</Title>
              <Text size="sm" c="dimmed">
                Canvas settings, file paths, templates, ignore rules, and scheduling.
              </Text>
            </Stack>
          </Group>
          {configpath && (
            <Text size="xs" c="dimmed" mt="xs">
              Config file: {configpath}
            </Text>
          )}
        </div>
        <Group>
          {hasUnsavedChanges && (
            <Badge color="yellow" variant="light">
              Unsaved changes
            </Badge>
          )}
          <Button
            variant="subtle"
            leftSection={<IconAdjustments size={16} />}
            onClick={onNavigateSettings}
          >
            Settings
          </Button>
          <Button variant="default" onClick={handleReset} disabled={saving}>
            Reset
          </Button>
          <Button
            leftSection={<IconDeviceFloppy size={16} />}
            loading={saving}
            disabled={saving || hasHandlebarsErrors}
            onClick={handleSaveClick}
          >
            Save changes
          </Button>
        </Group>
      </Group>

      {error !== null && (
        <Alert icon={<IconAlertCircle size={16} />} color="red" variant="light">
          {error}
        </Alert>
      )}

      {/* Canvas */}
      <Section title="Canvas" description="Canvas LMS API connection settings">
        <TextInput
          label="API Endpoint"
          placeholder="https://domain.instructure.com/api/v1/accounts/1"
          value={draft.canvas.endpoint}
          onChange={(e) => { setCanvas("endpoint", e.currentTarget.value); }}
          description="URL of Canvas endpoint, including account number"
        />
        <PasswordInput
          label="API Token"
          placeholder="Paste your Canvas API token here"
          value={draft.canvas.token}
          onChange={(e) => { setCanvas("token", e.currentTarget.value); }}
          description="Generate via Account > Profile > Settings > New Access Token"
        />
      </Section>

      {/* Year */}
      <Section title="Year" description="Year for templating. Leave blank to infer from timetable">
        <NumberInput
          label="Year"
          placeholder="e.g., 2025"
          value={draft.year ?? ""}
          onChange={(v) => { setYear(typeof v === "number" ? v : undefined); }}
        />
      </Section>

      {/* Paths */}
      <Section title="Paths" description="File system paths used by the sync process">
        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
          <TextInput
            label="Config file"
            value={draft.paths.config}
            disabled
            description="Self-referencing value within the config file"
          />
          <TextInput
            label="Staging directory"
            placeholder="./staging/"
            value={draft.paths.staging}
            onChange={(e) => { setPaths("staging", e.currentTarget.value); }}
            description="Working directory and cache for sync operations"
          />
          <TextInput
            label="Backups directory"
            placeholder="./backups/"
            value={draft.paths.backups}
            onChange={(e) => { setPaths("backups", e.currentTarget.value); }}
            description="Location to store sync backups"
          />
          <TextInput
            label="Logs directory"
            placeholder="./logs/"
            value={draft.paths.logs}
            onChange={(e) => { setPaths("logs", e.currentTarget.value); }}
            description="Location of execution logs"
          />
          <TextInput
            label="Edval JSON"
            placeholder="./input/timetable.json"
            value={draft.paths.edvalJson}
            onChange={(e) => { setPaths("edvalJson", e.currentTarget.value); }}
            description="Edval timetable exported in JSON format"
          />
          <TextInput
            label="ST_8827 CSV"
            placeholder="./input/ST_8827.csv"
            value={draft.paths.ST_8827}
            onChange={(e) => { setPaths("ST_8827", e.currentTarget.value); }}
            description="CASES21 EduHUB student export"
          />
          <TextInput
            label="SF_8827 CSV"
            placeholder="./input/SF_8827.csv"
            value={draft.paths.SF_8827}
            onChange={(e) => { setPaths("SF_8827", e.currentTarget.value); }}
            description="CASES21 EduHUB staff export"
          />
        </SimpleGrid>
      </Section>

      {/* Templates */}
      <Section
        title="Templates"
        description="Handlebars templates used to generate Canvas IDs and names"
      >
        <HandlebarsQuickReference />
        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
          {(
            [
              ["term_id", "Term ID", "{{year_number}}"],
              ["rotation_id", "Rotation ID", "{{year_number}} Semester {{rotation}}"],
              ["course_id", "Course ID", '{{#if (find course "_") }}{{course}}{{else}}{{course}}_{{year_digit}}{{/if}}'],
              ["course_short_name", "Course short name", "{{#if subject}}{{subject}}{{else}}{{course_id}}{{/if}}"],
              ["course_long_name", "Course long name", "{{subject}} ({{course_id}})"],
              ["section_id", "Section ID", "{{code}}"],
              ["section_name", "Section name", "{{#if rotationBits}}{{code}} (Semester {{rotationBits}}){{else}}{{code}}{{/if}}"],
            ] as const
          ).map(([key, label, placeholder]) => (
            <TemplateInput
              key={key}
              label={label}
              placeholder={placeholder}
              value={draft.template[key]}
              validation={templateValidation.results[key]}
              onChange={(value) => { setTemplate(key, value); }}
            />
          ))}
        </SimpleGrid>
      </Section>

      {/* Ignore */}
      <Section
        title="Ignore"
        description="Configure which entries are skipped during sync"
      >
        <Stack gap="md">
          {/* Boolean settings */}
          <Stack gap="xs">
            <Checkbox
              label="Ignore section dates"
              description="When enabled, section start and finish dates are ignored. Section dates will be read from term dates instead."
              checked={draft.ignore.section_dates}
              onChange={(e) => { setIgnore("section_dates", e.currentTarget.checked); }}
            />
            <Checkbox
              label="Ignore next year users"
              description="When enabled, users with start dates outside the current year are ignored (e.g., preventing year 7 students from being created before the new year begins)."
              checked={draft.ignore.next_year}
              onChange={(e) => { setIgnore("next_year", e.currentTarget.checked); }}
            />
          </Stack>

          <Divider />

          {/* Entry lists */}
          <Text fw={600} size="sm">Template Logic Expressions</Text>
          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="lg">
            {(
              [
                ["staff", "Staff"],
                ["students", "Students"],
                ["courses", "Courses"],
                ["sections", "Sections"],
              ] as const
            ).map(([key]) => (
              <IgnoreListSection
                key={key}
                category={key}
                entries={draft.ignore[key]}
                validations={ignoreValidation[key]}
                sampleContext={templateValidation.sectionContext}
                onAdd={(entry) => { setIgnore(key, [...draft.ignore[key], entry]); }}
                onDelete={(idx) => { setIgnore(key, draft.ignore[key].filter((_, i) => i !== idx)); }}
                onUpdate={(idx, entry) => {
                  const updated = [...draft.ignore[key]];
                  updated[idx] = entry;
                  setIgnore(key, updated);
                }}
              />
            ))}
          </SimpleGrid>
        </Stack>
      </Section>

      {/* Autoenrol */}
      <Section
        title="Autoenrol"
        description="Courses that staff or students are automatically enrolled in"
      >
        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
          <TagsInput
            label="Staff"
            value={draft.autoenroll.staff}
            onChange={(v) => { setAutoenroll("staff", v); }}
            placeholder="e.g., STAFF_INDUCTION"
            description="Course SIS IDs for automatic staff enrollment"
          />
          <TagsInput
            label="Students"
            value={draft.autoenroll.students}
            onChange={(v) => { setAutoenroll("students", v); }}
            placeholder="e.g., STUDENT_INDUCTION"
            description="Course SIS IDs for automatic student enrollment"
          />
        </SimpleGrid>
      </Section>

      {/* Cleanup */}
      <Section
        title="Cleanup"
        description="How many days to retain logs and backups before automatic deletion. Leave blank to keep indefinitely."
      >
        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
          <NumberInput
            label="Log retention (days)"
            placeholder="Leave blank to keep indefinitely"
            value={draft.cleanup.logs ?? ""}
            min={1}
            onChange={(v) => { setCleanup("logs", typeof v === "number" ? v : undefined); }}
          />
          <NumberInput
            label="Backup retention (days)"
            placeholder="Leave blank to keep indefinitely"
            value={draft.cleanup.backups ?? ""}
            min={1}
            onChange={(v) => { setCleanup("backups", typeof v === "number" ? v : undefined); }}
          />
        </SimpleGrid>
      </Section>

      {/* Schedule */}
      <Section
        title="Schedule"
        description="Automatically trigger a full sync on a cron schedule. Leave the cron expression blank to disable."
      >
        <Stack gap="sm">
          <CronInput
            value={draft.schedule?.cron}
            onChange={(v) => { setSchedule("cron", v); }}
          />
          <Checkbox
            label="Skip unchanged files"
            description="Skip the scheduled sync if none of the source files have changed since the last sync."
            checked={draft.schedule?.skipUnchanged ?? true}
            onChange={(e) => { setSchedule("skipUnchanged", e.currentTarget.checked); }}
          />
          <Checkbox
            label="Watch input files"
            description="Continuously monitor the input files (CASES21 + Edval) and trigger a sync automatically when any change is detected. Polls every 30s; waits 2 minutes of file stability before firing; enforces a 5-minute cooldown between triggered syncs. Runs independently of the cron schedule above."
            checked={draft.schedule?.watchInputFiles ?? false}
            onChange={(e) => { setSchedule("watchInputFiles", e.currentTarget.checked); }}
          />
        </Stack>
      </Section>
      </Stack>
    </>
  );
}

// ── ConfigPath Editor Modal ───────────────────────────────────────────────────

// ── ConfigPage — handles loading + dispatches ──────────────────────────────────

export default function ConfigPage() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const savedConfig = useAppSelector(selectConfig);
  const loading = useAppSelector(selectConfigLoading);
  const saving = useAppSelector(selectConfigSaving);
  const error = useAppSelector(selectConfigError);
  const configpath = useAppSelector(selectConfigPath);

  useEffect(() => {
    void dispatch(fetchConfig());
    return () => {
      void dispatch(clearConfigError());
      void dispatch(clearSettingsError());
    };
  }, [dispatch]);

  const handleSave = async (draft: EdvalToCanvasConfig) => {
    const result = await dispatch(saveConfig(draft));
    if (saveConfig.fulfilled.match(result)) {
      notifications.show({ color: "green", message: "Config saved successfully" });
    }
  };

  if (loading) {
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );
  }

  if (error && savedConfig === null) {
    return (
      <>
        <Stack p="lg" gap="lg">
          <Group justify="space-between" align="flex-start">
            <div>
              <Group gap="sm">
                <ThemeIcon color="blue" variant="light" size="lg" radius="md">
                  <IconSettings size={20} />
                </ThemeIcon>
                <Stack gap={2}>
                  <Title order={2}>Config</Title>
                  <Text size="sm" c="dimmed">
                    Reload or review the sync engine configuration.
                  </Text>
                </Stack>
              </Group>
            </div>
            <Group gap="xs">
              <Button
                variant="subtle"
                size="sm"
                rightSection={<IconRefresh size={16} />}
                onClick={() => { void dispatch(fetchConfig()); }}
              >
                Retry
              </Button>
            </Group>
          </Group>
          <Alert icon={<IconAlertCircle size={16} />} color="red" variant="light">
            {error}
          </Alert>
        </Stack>
      </>
    );
  }

  if (savedConfig === null) {
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );
  }

  return (
    <>
      <ConfigForm
        // key forces full remount (and draft reset) if savedConfig identity changes
        key={JSON.stringify(savedConfig)}
        initialConfig={savedConfig}
        saving={saving}
        error={error}
        onSave={(draft) => { void handleSave(draft); }}
        configpath={configpath}
        onNavigateSettings={() => { void navigate("/settings"); }}
      />
    </>
  );
}
