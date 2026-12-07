"use client";

/* eslint-disable react-refresh/only-export-components -- this module exports helper types/utils alongside the TextEditor component */
/* eslint-disable react-hooks/refs -- TipTap extensions intentionally use ref-backed callbacks to avoid recreating the editor */

import * as Popover from "@radix-ui/react-popover";
import { cn } from "@/lib/utils";
import Document from "@tiptap/extension-document";
import HardBreak from "@tiptap/extension-hard-break";
import Mention from "@tiptap/extension-mention";
import Paragraph from "@tiptap/extension-paragraph";
import Placeholder from "@tiptap/extension-placeholder";
import Text from "@tiptap/extension-text";
import {
  EditorContent,
  Extension,
  useEditor,
  type Editor,
} from "@tiptap/react";
import type { SuggestionOptions } from "@tiptap/suggestion";
import Suggestion from "@tiptap/suggestion";
import * as React from "react";
import { useImperativeHandle, useState } from "react";

/**
 * Result of extracting images from clipboard data.
 */
export interface ImageItems {
  imageItems: File[];
  hasText: boolean;
}

/**
 * Returns images array and hasText bool from clipboard data.
 */
export function getImageItems(
  clipboardData: DataTransfer | null | undefined,
): ImageItems {
  const items = Array.from(clipboardData?.items ?? []);
  const imageItems: File[] = [];

  for (const item of items) {
    if (!item.type.startsWith("image/")) {
      continue;
    }

    const image = item.getAsFile();
    if (image) {
      imageItems.push(image);
    }
  }

  const text = clipboardData?.getData("text/plain") ?? "";

  return {
    imageItems,
    hasText: text.length > 0 ? true : false,
  };
}

/**
 * Minimal editor interface exposed to parent components.
 */
export interface TamboEditor {
  focus(position?: "start" | "end"): void;
  setContent(content: string): void;
  appendText(text: string): void;
  getTextWithResourceURIs(): {
    text: string;
    resourceNames: Record<string, string>;
  };
  hasMention(id: string): boolean;
  insertMention(id: string, label: string): void;
  setEditable(editable: boolean): void;
  isFocused(): boolean;
}

interface SuggestionItem {
  id: string;
  name: string;
  icon?: React.ReactNode;
}

export interface ResourceItem extends SuggestionItem {
  componentData?: unknown;
}

export interface PromptItem extends SuggestionItem {
  text: string;
}

export interface TextEditorProps {
  value: string;
  onChange: (text: string) => void;
  onResourceNamesChange: (
    resourceNames:
      | Record<string, string>
      | ((prev: Record<string, string>) => Record<string, string>),
  ) => void;
  onKeyDown?: (event: React.KeyboardEvent) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  /** Submit handler for Enter key behavior */
  onSubmit: (e: React.FormEvent) => Promise<void>;
  /** Called when an image is pasted into the editor */
  onAddImage: (file: File) => Promise<void>;
  /** Called when resource search query changes */
  onSearchResources: (query: string) => void;
  /** Current list of resources to show in the "@" suggestion menu */
  resources: ResourceItem[];
  /** Called when prompt search query changes */
  onSearchPrompts: (query: string) => void;
  /** Current list of prompts to show in the "/" suggestion menu */
  prompts: PromptItem[];
  /** Called when a resource is selected from the "@" menu */
  onResourceSelect: (item: ResourceItem) => void;
  /** Called when a prompt is selected from the "/" menu */
  onPromptSelect: (item: PromptItem) => void;
}

interface SuggestionState<T extends SuggestionItem> {
  isOpen: boolean;
  items: T[];
  selectedIndex: number;
  position: { top: number; left: number; lineHeight: number } | null;
  command: ((item: T) => void) | null;
}

interface SuggestionRef<T extends SuggestionItem> {
  state: SuggestionState<T>;
  setState: (update: Partial<SuggestionState<T>>) => void;
}

/** Translate the editor cursor rectangle into suggestion popup coordinates. */
function getPositionFromClientRect(
  clientRect?: (() => DOMRect | null) | null,
): { top: number; left: number; lineHeight: number } | null {
  if (!clientRect) return null;
  const rect = clientRect();
  if (!rect) return null;
  const lineHeight = rect.height || 20;
  return { top: rect.bottom, left: rect.left, lineHeight };
}

interface SuggestionPopoverProps<T extends SuggestionItem> {
  state: SuggestionState<T>;
  onClose: () => void;
  defaultIcon: React.ReactNode;
  emptyMessage: string;
  monoSecondary?: boolean;
}

/** Render and position the editor's suggestion menu without stealing focus. */
function SuggestionPopover<T extends SuggestionItem>({
  state,
  onClose,
  defaultIcon,
  emptyMessage,
  monoSecondary = false,
}: SuggestionPopoverProps<T>) {
  if (!state.isOpen || !state.position) return null;

  const sideOffset = state.position.lineHeight + 4;

  return (
    <Popover.Root
      open={state.isOpen}
      onOpenChange={/* Notify the editor when the menu closes. */ (open) => !open && onClose()}
    >
      <Popover.Anchor asChild>
        <div
          style={{
            position: "fixed",
            top: `${state.position.top}px`,
            left: `${state.position.left}px`,
            width: 0,
            height: 0,
            pointerEvents: "none",
          }}
        />
      </Popover.Anchor>
      <Popover.Content
        side="bottom"
        align="start"
        sideOffset={sideOffset}
        className="z-50 w-96 rounded-md border bg-popover p-0 shadow-md animate-in fade-in-0 zoom-in-95"
        onOpenAutoFocus={/* Keep focus in the editor when the popup changes state. */ (e) => e.preventDefault()}
        onCloseAutoFocus={/* Keep focus in the editor when the popup changes state. */ (e) => e.preventDefault()}
        onEscapeKeyDown={(e) => {
          // Handle Escape without letting the popover move editor focus.
          e.preventDefault();
          onClose();
        }}
      >
        {state.items.length === 0 ? (
          <div className="px-3 py-2 text-sm text-muted-foreground">
            {emptyMessage}
          </div>
        ) : (
          <div className="flex flex-col gap-0.5 p-1">
            {state.items.map(/* Render a suggestion with its label and selected styling. */ (item, index) => (
              <button
                key={item.id}
                type="button"
                className={cn(
                  "flex items-start gap-2 px-2 py-2 text-sm rounded-md text-left",
                  "hover:bg-accent hover:text-accent-foreground transition-colors",
                  index === state.selectedIndex &&
                  "bg-accent text-accent-foreground",
                )}
                onClick={/* Run the editor command for the clicked item. */ () => state.command?.(item)}
              >
                {item.icon ?? defaultIcon}
                <div className="flex-1 min-w-0">
                  <div className="font-medium truncate">{item.name}</div>
                  <div
                    className={cn(
                      "text-xs text-muted-foreground truncate",
                      monoSecondary && "font-mono",
                    )}
                  >
                    {item.id}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </Popover.Content>
    </Popover.Root>
  );
}

/** Check whether the document already contains a mention with this label. */
function checkMentionExists(editor: Editor, label: string): boolean {
  if (!editor.state?.doc) return false;
  let exists = false;
  // Look for a mention node carrying the candidate label.
  editor.state.doc.descendants((node) => {
    if (node.type.name === "mention") {
      const mentionLabel = node.attrs.label as string;
      if (mentionLabel === label) {
        exists = true;
        return false;
      }
    }
    return true;
  });
  return exists;
}

/** Configure the editor's at-sign resource suggestion behavior. */
function createResourceMentionConfig(
  onSearchChange: (query: string) => void,
  onSelect: (item: ResourceItem) => void,
  getStateRef: () => SuggestionRef<ResourceItem>,
): Omit<SuggestionOptions, "editor"> {
  return {
    char: "@",
    /** Forward the query to the external resource provider. */
    items: ({ query }) => {
      onSearchChange(query);
      return [];
    },

    /** Build the lifecycle handlers for the resource suggestion menu. */
    render: () => {
      /** Bind the TipTap insertion command to the resource selection callback. */
      const createWrapCommand =
        (
          editor: Editor,
          tiptapCommand: (attrs: { id: string; label: string }) => void,
        ) =>
          (item: ResourceItem) => {
            // Insert the resource mention unless it is already present.
            if (checkMentionExists(editor, item.name)) return;
            tiptapCommand({ id: item.id, label: item.name });
            onSelect(item);
          };

      return {
        /** Open the resource menu at the cursor with an insertion command. */
        onStart: (props) => {
          getStateRef().setState({
            isOpen: true,
            selectedIndex: 0,
            position: getPositionFromClientRect(props.clientRect),
            command: createWrapCommand(props.editor, props.command),
          });
        },
        /** Refresh the resource menu position and insertion command as the query changes. */
        onUpdate: (props) => {
          getStateRef().setState({
            position: getPositionFromClientRect(props.clientRect),
            command: createWrapCommand(props.editor, props.command),
            selectedIndex: 0,
          });
        },
        /** Handle resource-menu navigation keys while the menu is open. */
        onKeyDown: ({ event }) => {
          const { state, setState } = getStateRef();
          if (!state.isOpen) return false;

          const handlers: Record<string, () => boolean> = {
            /** Move to the previous suggestion, wrapping at the top of the list. */
            ArrowUp: () => {
              if (state.items.length === 0) return false;
              setState({
                selectedIndex:
                  (state.selectedIndex - 1 + state.items.length) %
                  state.items.length,
              });
              return true;
            },
            /** Move to the next suggestion, wrapping at the bottom of the list. */
            ArrowDown: () => {
              if (state.items.length === 0) return false;
              setState({
                selectedIndex: (state.selectedIndex + 1) % state.items.length,
              });
              return true;
            },
            /** Run the command for the currently highlighted item. */
            Enter: () => {
              const item = state.items[state.selectedIndex];
              if (item && state.command) {
                state.command(item);
                return true;
              }
              return false;
            },
            /** Close the suggestion menu in response to Escape. */
            Escape: () => {
              setState({ isOpen: false });
              return true;
            },
          };

          const handler = handlers[event.key];
          if (handler) {
            event.preventDefault();
            return handler();
          }
          return false;
        },
        /** Close the popup when TipTap exits suggestion mode. */
        onExit: () => {
          getStateRef().setState({ isOpen: false });
        },
      };
    },
  };
}

/** Create a TipTap extension for finding prompts with a slash command. */
function createPromptCommandExtension(
  onSearchChange: (query: string) => void,
  onSelect: (item: PromptItem) => void,
  getStateRef: () => SuggestionRef<PromptItem>,
) {
  return Extension.create({
    name: "promptCommand",

    /** Register the editor plugin that handles slash-triggered suggestions. */
    addProseMirrorPlugins() {
      return [
        Suggestion({
          editor: this.editor,
          char: "/",
          /** Ask for matching prompts only while the editor contains a slash query. */
          items: ({ query, editor }) => {
            const editorValue = editor.getText().replace("/", "").trim();
            if (editorValue.length > 0) {
              getStateRef().setState({ isOpen: false });
              return [];
            }
            onSearchChange(query);
            return [];
          },
          /** Build the handlers that coordinate TipTap with the prompt menu. */
          render: () => {
            let createCommand: ((item: PromptItem) => void) | null = null;

            return {
              /** Open the prompt menu and bind its initial selection command. */
              onStart: (props) => {
                createCommand = (item: PromptItem) => {
                  // Remove the slash query from the document before selecting the prompt.
                  props.editor.commands.deleteRange({
                    from: props.range.from,
                    to: props.range.to,
                  });
                  onSelect(item);
                };
                getStateRef().setState({
                  isOpen: true,
                  selectedIndex: 0,
                  position: getPositionFromClientRect(props.clientRect),
                  command: createCommand,
                });
              },
              /** Refresh the prompt command and cursor position as the query changes. */
              onUpdate: (props) => {
                createCommand = (item: PromptItem) => {
                  // Remove the slash query from the document before selecting the prompt.
                  props.editor.commands.deleteRange({
                    from: props.range.from,
                    to: props.range.to,
                  });
                  onSelect(item);
                };
                getStateRef().setState({
                  position: getPositionFromClientRect(props.clientRect),
                  command: createCommand,
                  selectedIndex: 0,
                });
              },
              /** Handle prompt-menu navigation keys while the menu is open. */
              onKeyDown: ({ event }) => {
                const { state, setState } = getStateRef();
                if (!state.isOpen) return false;

                const handlers: Record<string, () => boolean> = {
                  /** Move to the previous suggestion, wrapping at the top of the list. */
                  ArrowUp: () => {
                    if (state.items.length === 0) return false;
                    setState({
                      selectedIndex:
                        (state.selectedIndex - 1 + state.items.length) %
                        state.items.length,
                    });
                    return true;
                  },
                  /** Move to the next suggestion, wrapping at the bottom of the list. */
                  ArrowDown: () => {
                    if (state.items.length === 0) return false;
                    setState({
                      selectedIndex:
                        (state.selectedIndex + 1) % state.items.length,
                    });
                    return true;
                  },
                  /** Run the command for the currently highlighted item. */
                  Enter: () => {
                    const item = state.items[state.selectedIndex];
                    if (item && state.command) {
                      state.command(item);
                      return true;
                    }
                    return false;
                  },
                  /** Close the suggestion menu in response to Escape. */
                  Escape: () => {
                    setState({ isOpen: false });
                    return true;
                  },
                };

                const handler = handlers[event.key];
                if (handler) {
                  event.preventDefault();
                  return handler();
                }
                return false;
              },
              /** Close the popup when TipTap exits suggestion mode. */
              onExit: () => {
                getStateRef().setState({ isOpen: false });
              },
            };
          },
        }),
      ];
    },
  });
}

/** Serialize the editor text with resource URIs and collect mention labels. */
function getTextWithResourceURIs(editor: Editor | null): {
  text: string;
  resourceNames: Record<string, string>;
} {
  if (!editor?.state?.doc) return { text: "", resourceNames: {} };

  let text = "";
  const resourceNames: Record<string, string> = {};

  // Translate mention nodes and gather text from the document.
  editor.state.doc.descendants((node) => {
    if (node.type.name === "mention") {
      const id = node.attrs.id ?? "";
      const label = node.attrs.label ?? "";
      text += `@${id}`;
      if (label && id) {
        resourceNames[id] = label;
      }
    } else if (node.type.name === "hardBreak") {
      text += "\n";
    } else if (node.isText) {
      text += node.text;
    }
    return true;
  });

  return { text, resourceNames };
}

/** Manage suggestion state and make the latest state accessible to editor callbacks. */
function useSuggestionState<T extends SuggestionItem>(
  externalItems?: T[],
): [SuggestionState<T>, React.MutableRefObject<SuggestionRef<T>>] {
  const [state, setStateInternal] = useState<SuggestionState<T>>({
    isOpen: false,
    items: externalItems ?? [],
    selectedIndex: 0,
    position: null,
    command: null,
  });

  /** Apply a partial update to the current suggestion state. */
  const setState = React.useCallback((update: Partial<SuggestionState<T>>) => {
    // Merge the changed suggestion properties into the existing state.
    setStateInternal((prev) => ({ ...prev, ...update }));
  }, []);

  const stateRef = React.useRef<SuggestionRef<T>>({ state, setState });

  // Keep the imperative state reference synchronized with React state.
  React.useEffect(() => {
    stateRef.current = { state, setState };
  }, [state, setState]);

  // Adopt new external suggestions and keep the selection within their bounds.
  React.useEffect(() => {
    if (externalItems !== undefined) {
      // Replace the result list and clamp the selected index.
      setStateInternal((prev) => {
        if (prev.items === externalItems) return prev;
        const maxIndex = Math.max(externalItems.length - 1, 0);
        return {
          ...prev,
          items: externalItems,
          selectedIndex: Math.min(prev.selectedIndex, maxIndex),
        };
      });
    }
  }, [externalItems]);

  return [state, stateRef];
}

/** Render a TipTap editor with prompt suggestions and MCP resource mentions. */
export const TextEditor = React.forwardRef<TamboEditor, TextEditorProps>(
  (props, ref) => {
    const {
      value,
      onChange,
      onResourceNamesChange,
      onKeyDown,
      placeholder = "What do you want to do?",
      disabled = false,
      className,
      onSubmit,
      onAddImage,
      onSearchResources,
      resources,
      onSearchPrompts,
      prompts,
      onResourceSelect,
      onPromptSelect,
    } = props;

    const [resourceState, resourceRef] = useSuggestionState<ResourceItem>(resources);
    const [promptState, promptRef] = useSuggestionState<PromptItem>(prompts);

    const callbacksRef = React.useRef({
      onSearchResources,
      onResourceSelect,
      onSearchPrompts,
      onPromptSelect,
      onSubmit,
      onKeyDown,
      onChange,
      onAddImage,
      value
    });

    // Keep the editor's long-lived callbacks in sync with current props.
    React.useEffect(() => {
      callbacksRef.current = {
        onSearchResources,
        onResourceSelect,
        onSearchPrompts,
        onPromptSelect,
        onSubmit,
        onKeyDown,
        onChange,
        onAddImage,
        value
      };
    }, [onSearchResources, onResourceSelect, onSearchPrompts, onPromptSelect, onSubmit, onKeyDown, onChange, value]);

    const editor = useEditor({
      extensions: [
        Document,
        Paragraph,
        Text,
        HardBreak,
        Placeholder.configure({ placeholder }),
        Mention.configure({
          HTMLAttributes: {
            class: "mention resource inline-flex items-center rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground",
          },
          suggestion: createResourceMentionConfig(
            onSearchResources,
            onResourceSelect,
            // Expose the latest resource suggestion state to the editor plugin.
            // eslint-disable-next-line react-hooks/refs
            () => resourceRef.current,
          ),
          /** Format the displayed resource label with its at-sign prefix. */
          renderLabel: ({ node }) => `@${(node.attrs.label as string) ?? ""}`,
        }),
        createPromptCommandExtension(
          onSearchPrompts,
          onPromptSelect,
          // Expose the latest prompt suggestion state to the editor plugin.
          // eslint-disable-next-line react-hooks/refs
          () => promptRef.current,
        ),
      ],
      content: value,
      editable: !disabled,
      /** Send changes to the text and resource mentions back to the message draft. */
      onUpdate: ({ editor: ed }) => {
        const { text, resourceNames } = getTextWithResourceURIs(ed);
        if (text !== callbacksRef.current.value) {
          callbacksRef.current.onChange(text);
        }
        if (onResourceNamesChange) {
          // Merge the editor's current mention labels into the known resources.
          onResourceNamesChange((prev) => ({ ...prev, ...resourceNames }));
        }
      },
      editorProps: {
        attributes: {
          class: cn(
            "tiptap prose prose-sm max-w-none focus:outline-none p-3 rounded-t-lg bg-transparent text-sm leading-relaxed min-h-[82px] max-h-[40vh] overflow-y-auto break-words whitespace-pre-wrap",
            className,
          ),
        },
        /** Stage clipboard images while preserving normal paste when text is present. */
        handlePaste: (_view, event) => {
          const { imageItems, hasText } = getImageItems(event.clipboardData);
          if (imageItems.length === 0) return false;
          if (!hasText) event.preventDefault();
          void (async () => {
            // Add the clipboard images to the draft in order.
            for (const item of imageItems) {
              await callbacksRef.current.onAddImage?.(item);
            }
          })();
          return !hasText;
        },
        /** Route Enter to submission when it is not reserved for an open suggestion menu. */
        handleKeyDown: (_view, event) => {
          if (resourceRef.current.state.isOpen || promptRef.current.state.isOpen) return false;

          if (event.key === "Enter" && !event.shiftKey) {
            const currentText = _view.state.doc.textContent.trim();
            if (currentText) {
              event.preventDefault();
              void callbacksRef.current.onSubmit(event as unknown as React.FormEvent);
              return true;
            }
          }
          if (callbacksRef.current.onKeyDown) {
            callbacksRef.current.onKeyDown(event as unknown as React.KeyboardEvent);
          }
          return false;
        },
      },
    }, []);

    useImperativeHandle(ref, /* Expose editing and resource-mention commands to the input controls. */ () => ({
      /** Focus the editor at the requested position. */
      focus: (pos) => editor?.commands.focus(pos),
      /** Replace the editor's contents. */
      setContent: (c) => editor?.commands.setContent(c),
      /** Focus the end of the editor and insert the provided text. */
      appendText: (t) => editor?.chain().focus("end").insertContent(t).run(),
      /** Read the editor's serialized text and resource labels. */
      getTextWithResourceURIs: () => getTextWithResourceURIs(editor),
      /** Check whether the document already contains the requested resource ID. */
      hasMention: (id) => {
        if (!editor) return false;
        let exists = false;
        // Match the ID on a mention node.
        editor.state.doc.descendants(n => {
          if (n.type.name === 'mention' && n.attrs.id === id) { exists = true; return false; }
          return true;
        });
        return exists;
      },
      /** Insert a resource mention followed by a space at the current caret. */
      insertMention: (id, label) => {
        editor?.chain().focus().insertContent([{ type: "mention", attrs: { id, label } }, { type: "text", text: " " }]).run();
      },
      /** Enable or disable editing of the document. */
      setEditable: (e) => editor?.setEditable(e),
      /** Report whether the editor currently has focus. */
      isFocused: () => !!editor?.isFocused,
    }), [editor]);

    // Keep editor content in sync with value prop (important for clearing)
    React.useEffect(() => {
      if (!editor) return;
      const { text } = getTextWithResourceURIs(editor);
      if (value !== text) {
        editor.commands.setContent(value);
      }
    }, [value, editor]);

    return (
      <div className="relative w-full">
        <EditorContent editor={editor} />
        <SuggestionPopover
          state={resourceState}
          onClose={/* Close the resource suggestion popup. */ () => resourceRef.current.setState({ isOpen: false })}
          defaultIcon={<CuboidIcon />}
          emptyMessage="No resources found"
        />
        <SuggestionPopover
          state={promptState}
          onClose={/* Close the prompt suggestion popup. */ () => promptRef.current.setState({ isOpen: false })}
          defaultIcon={<FileTextIcon />}
          emptyMessage="No prompts found"
        />
      </div>
    );
  }
);

TextEditor.displayName = "TextEditor";

/** Draw the default icon for resource suggestions. */
function CuboidIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-cuboid">
      <path d="m21.12 6.4-6.05-4.06a2 2 0 0 0-2.17-.05L2.84 8.41A2 2 0 0 0 2 10.42v6.23a2 2 0 0 0 .88 1.66l6.05 4.07a2 2 0 0 0 2.17.05l10.06-6.12A2 2 0 0 0 22 14.73V8.46a2 2 0 0 0-.88-1.66z" />
      <polyline points="12 22 12 12 22 8.5" />
      <polyline points="2 8.5 12 12" />
    </svg>
  );
}

/** Draw the default icon for prompt suggestions. */
function FileTextIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-file-text">
      <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="16" y1="13" x2="8" y2="13" />
      <line x1="16" y1="17" x2="8" y2="17" />
      <line x1="10" y1="9" x2="8" y2="9" />
    </svg>
  );
}
