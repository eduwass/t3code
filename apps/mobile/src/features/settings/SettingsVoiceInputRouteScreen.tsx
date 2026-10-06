import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";
import { useAtomValue } from "@effect/atom-react";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { mobilePreferencesAtom, saveMobilePreferences } from "../../state/preferences";
import { useAtomCommand } from "../../state/use-atom-command";
import { ListChoiceRow as SettingsChoiceRow } from "../../components/ui/ListChoiceRow";
import { SettingsScreen } from "./components/SettingsScreen";
import { SettingsSection } from "./components/SettingsSection";

// Locales Apple's on-device transcriber supports; its native module does not expose the list.
const LANGUAGES = [
  { locale: undefined, label: "Automatic", description: "Uses the app's language." },
  { locale: "en-US", label: "English (US)", description: "English (United States)" },
  { locale: "en-GB", label: "English (UK)", description: "English (United Kingdom)" },
  { locale: "es-ES", label: "Español (España)", description: "Spanish (Spain)" },
  { locale: "es-MX", label: "Español (México)", description: "Spanish (Mexico)" },
  { locale: "fr-FR", label: "Français", description: "French" },
  { locale: "de-DE", label: "Deutsch", description: "German" },
  { locale: "it-IT", label: "Italiano", description: "Italian" },
  { locale: "pt-BR", label: "Português (Brasil)", description: "Portuguese (Brazil)" },
  { locale: "ja-JP", label: "日本語", description: "Japanese" },
  { locale: "ko-KR", label: "한국어", description: "Korean" },
  { locale: "zh-CN", label: "中文（普通话）", description: "Chinese (Mandarin)" },
] as const;

export function SettingsVoiceInputRouteScreen() {
  const insets = useSafeAreaInsets();
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const selectedLocale = useAtomValue(mobilePreferencesAtom, (result) =>
    AsyncResult.isSuccess(result) ? result.value.voiceInputLanguage : null,
  );

  return (
    <SettingsScreen title="Voice input">
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        className="flex-1"
        contentContainerClassName="gap-3 px-5 pt-4"
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 18) + 18 }}
      >
        <SettingsSection title="Language">
          {LANGUAGES.map((option, index) => (
            <SettingsChoiceRow
              key={option.label}
              label={option.label}
              description={option.description}
              selected={selectedLocale === option.locale}
              separated={index > 0}
              disabled={selectedLocale === null}
              onPress={() => void savePreferences({ voiceInputLanguage: option.locale })}
            />
          ))}
        </SettingsSection>
      </ScrollView>
    </SettingsScreen>
  );
}
