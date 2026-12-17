// T3 Space fork: Labs switch for the native Ortho issue tracker integration.
import { ScopedSwitch } from "./ScopedSwitch";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

export function OrthoIntegrationRow() {
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const searchableSetting = useSearchableSetting();
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("ortho-integration")}
      settingKeys={["orthoIntegrationEnabled"]}
      description="Enable Ortho as a native issue tracker in Settings, Issues, thread links, and MCP issue tools. Configure your Ortho server URL and API key under Connections → Issue trackers."
      control={
        <ScopedSwitch
          settingKeys={["orthoIntegrationEnabled"]}
          checked={settings.orthoIntegrationEnabled}
          onCheckedChange={(checked) =>
            updateSettings({ orthoIntegrationEnabled: Boolean(checked) })
          }
          aria-label="Ortho integration"
        />
      }
    />
  );
}
