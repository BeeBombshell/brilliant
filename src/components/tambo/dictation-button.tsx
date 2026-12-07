import { Tooltip } from "@/components/tambo/message-suggestions";
import { useTamboThreadInput, useTamboVoice } from "@tambo-ai/react";
import { Loader2Icon, Mic, Square } from "lucide-react";
import { useEffect, useRef } from "react";

/**
 * Button for dictating speech into the message input.
 */
export default function DictationButton() {
  const {
    startRecording,
    stopRecording,
    isRecording,
    isTranscribing,
    transcript,
    transcriptionError,
  } = useTamboVoice();
  const { setValue } = useTamboThreadInput();
  const lastProcessedTranscriptRef = useRef<string>("");

  /** Reset transcript tracking and begin recording. */
  const handleStartRecording = () => {
    lastProcessedTranscriptRef.current = "";
    startRecording();
  };

  /** End the current dictation recording. */
  const handleStopRecording = () => {
    stopRecording();
  };

  // Append fresh dictation text while ignoring repeated transcript updates.
  useEffect(() => {
    const nextTranscript = transcript?.trim();
    if (!nextTranscript) return;

    const prevTranscript = lastProcessedTranscriptRef.current;
    if (nextTranscript === prevTranscript) return;

    lastProcessedTranscriptRef.current = nextTranscript;

    // Merge the new transcript with the existing input, accounting for repeated prefixes.
    setValue((prevValue) => {
      let toAppend = nextTranscript;

      if (prevTranscript && nextTranscript.startsWith(prevTranscript)) {
        toAppend = nextTranscript.slice(prevTranscript.length).trimStart();
        if (!toAppend) return prevValue;
      }

      const trimmedPrevValue = prevValue.trimEnd();
      return trimmedPrevValue ? `${trimmedPrevValue} ${toAppend}` : toAppend;
    });
  }, [transcript, setValue]);

  if (isTranscribing) {
    return (
      <div className="p-2 rounded-md">
        <Loader2Icon className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex flex-row items-center gap-2">
      {transcriptionError ? (
        <span className="text-sm text-red-500">{transcriptionError}</span>
      ) : null}
      {isRecording ? (
        <Tooltip content="Stop">
          <button
            type="button"
            onClick={handleStopRecording}
            aria-label="Stop dictation"
            className="p-2 rounded-md cursor-pointer hover:bg-muted"
          >
            <Square className="h-4 w-4 text-red-500 fill-current animate-pulse" />
          </button>
        </Tooltip>
      ) : (
        <Tooltip content="Dictate">
          <button
            type="button"
            onClick={handleStartRecording}
            aria-label="Start dictation"
            className="p-2 rounded-md cursor-pointer hover:bg-muted"
          >
            <Mic className="h-5 w-5" />
          </button>
        </Tooltip>
      )}
    </div>
  );
}
