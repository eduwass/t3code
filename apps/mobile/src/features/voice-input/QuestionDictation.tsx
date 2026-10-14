import { useEffect, useRef } from "react";
import { View } from "react-native";
import { useMessages } from "gt-react-native";

import {
  ComposerDictationButton,
  ComposerDictationError,
  VoiceWaveform,
} from "./ComposerDictationControl";
import { useVoiceInputController } from "./useVoiceInputController";
import { resolveVoiceComposerPresentation } from "./voiceInputPresentation";

/**
 * Dictation for a question's custom answer. Render it right after the answer
 * input, inside a relative wrapper around both: the microphone (Stop while
 * recording) sits over the input's bottom-right corner, and the level or an
 * error covers the input. The transcript is appended to the answer.
 */
export function QuestionDictation(props: {
  readonly ownerKey: string;
  readonly value: string;
  readonly onChangeText: (value: string) => void;
  readonly disabled: boolean;
}) {
  const m = useMessages();
  const value = useRef(props.value);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the voice controller reads the answer text when dictation ends
  useEffect(() => {
    value.current = props.value;
  }, [props.value]);

  const voice = useVoiceInputController({
    ownerKey: props.ownerKey,
    label: "Answer",
    readDraftMessage: () => value.current,
    selection: { start: props.value.length, end: props.value.length },
    disabled: props.disabled,
    onChangeDraftMessage: props.onChangeText,
    onChangeSelection: () => {},
  });
  const { statusLabel } = resolveVoiceComposerPresentation(voice.state, m);

  return (
    <>
      {statusLabel !== null ? (
        // Covers the answer box so dictation is visible without scrolling; a long error grows
        // upward. The box and its text come back when dictation ends.
        <View className="absolute inset-x-0 bottom-0 z-10 min-h-full justify-center rounded-2xl border border-input-border bg-input pr-12">
          {voice.state.phase === "error" ? (
            <ComposerDictationError
              error={voice.state.error}
              code={voice.state.errorCode}
              onDismiss={voice.cancel}
            />
          ) : (
            <View className="flex-row items-center pl-3.5">
              <VoiceWaveform audioLevels={voice.audioLevels} />
            </View>
          )}
        </View>
      ) : null}
      <View className="absolute right-1 bottom-[5px] z-20">
        <ComposerDictationButton
          state={voice.state}
          statusLabel={statusLabel}
          isAvailable={voice.isAvailable}
          disabled={props.disabled}
          onStart={voice.start}
          onStop={voice.stop}
          onCancel={voice.cancel}
        />
      </View>
    </>
  );
}
