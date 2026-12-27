import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Maximize2, PanelRightClose, X } from "lucide-react";
import {
  channelUnreadAfter,
  isChannelSystemMessage,
  type ChannelCatalogEntry,
  type ChannelState,
  type PostChannelMessageInput,
} from "@channels/model";
import { channelMutations } from "@channels/mutations";
import { channelQueries } from "@channels/queries";
import type { PaneVariant } from "@/shared/panes/PaneSlots";
import { TranscriptSkeleton } from "@/shared/messages/TranscriptSkeleton";
import { Button } from "@/shared/ui/button";
import { Checkbox } from "@/shared/ui/checkbox";
import { ScrollableFade } from "@/shared/ui/scrollable-fade";
import { cn } from "@/shared/utils";
import { ChannelComposer, type ChannelComposerHandle } from "../../ChannelComposer";
import { ChannelPaneProvider, useChannelPane } from "../ChannelPaneContext";
import { CHANNEL_OVERVIEW_WIDTH } from "../overview/ChannelOverview";
import { TranscriptDivider, TranscriptRowContent } from "../transcript/ChannelTranscript";
import { channelUserPostedThrough, threadRows } from "../transcript/transcriptRows";
import { ChannelThreadResizeHandle } from "./ChannelThreadResizeHandle";

type ChannelThreadPost = Pick<
  PostChannelMessageInput,
  "content" | "attachments" | "threadRootSequence" | "alsoPostToChannel"
>;

/**
 * Where an open thread sits. A normal pane puts it beside the transcript once the pane is wide
 * enough for both, wider still while the overview is docked; a compact pane always covers the
 * transcript with it.
 */
export function threadPaneLayout(variant: PaneVariant, overviewDocked: boolean) {
  if (variant === "compact") return "overlay";
  return overviewDocked ? "besideDocked" : "beside";
}

const OVERLAY = "z-30 col-span-full row-span-full row-start-1 min-h-0";

export const THREAD_PANE_CLASS: Record<ReturnType<typeof threadPaneLayout>, string> = {
  overlay: OVERLAY,
  beside: cn(
    OVERLAY,
    "@3xl/channel:z-auto @3xl/channel:col-span-1 @3xl/channel:col-start-2 @3xl/channel:w-(--thread-width) @3xl/channel:max-w-(--thread-max-width)",
  ),
  besideDocked: cn(
    OVERLAY,
    "@5xl/channel:z-auto @5xl/channel:col-span-1 @5xl/channel:col-start-2 @5xl/channel:w-(--thread-width) @5xl/channel:max-w-(--thread-max-width)",
  ),
};

/** One thread: its root, its replies, and a composer that replies there. Reading it reads the
 *  thread, never the Channel. */
export function ChannelThreadPanel({
  entry,
  state,
  rootSequence,
  layout,
  isVisible,
  expanded,
  onExpandedChange,
  onClose,
  onPost,
}: {
  entry: ChannelCatalogEntry;
  state: ChannelState;
  rootSequence: number;
  layout: ReturnType<typeof threadPaneLayout>;
  isVisible: boolean;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  onClose: () => void;
  onPost: (message: ChannelThreadPost) => Promise<unknown>;
}) {
  const pane = useChannelPane();
  const channelId = state.channel.id;
  const summary = state.threads.find((thread) => thread.rootSequence === rootSequence);
  const { data, isError, isFetching, refetch } = useQuery(
    channelQueries.thread(channelId, rootSequence),
  );
  // Keep the divider for unread replies present on arrival, not for later live replies.
  const [unreadAfter] = useState(() => (summary ? channelUnreadAfter(summary) : null));
  const composerRef = useRef<ChannelComposerHandle>(null);
  const scrollRef = useRef<HTMLElement>(null);
  const [alsoPostToChannel, setAlsoPostToChannel] = useState(false);
  const [width, setWidth] = useState(400);
  const splitControls =
    layout === "beside"
      ? "@3xl/channel:flex"
      : layout === "besideDocked"
        ? "@5xl/channel:flex"
        : "";
  const docked = layout === "besideDocked";
  const style: CSSProperties & Record<"--thread-width" | "--thread-max-width", string> = {
    "--thread-width": `${width}px`,
    "--thread-max-width": `calc(100cqw - ${320 + (docked ? CHANNEL_OVERVIEW_WIDTH : 0)}px)`,
  };

  const { mutate: markRead } = useMutation(channelMutations.markThreadRead());
  const shownThrough = data?.replies.at(-1)?.sequence;
  const seenThrough = Math.max(summary?.seenThrough ?? 0, data?.thread.seenThrough ?? 0);
  useEffect(() => {
    if (!isVisible || shownThrough === undefined || seenThrough >= shownThrough) return;
    markRead({ channelId, rootSequence, sequence: shownThrough });
  }, [channelId, isVisible, markRead, rootSequence, seenThrough, shownThrough]);

  const loadedRoot = pane.message(rootSequence);
  const root =
    data?.root ?? (loadedRoot && !isChannelSystemMessage(loadedRoot) ? loadedRoot : undefined);
  const rows = root
    ? threadRows(root, data?.replies ?? [], {
        lead: pane.lead,
        members: pane.members,
        bookmarks: pane.bookmarks,
        unreadAfter,
        // Only a main-transcript message acknowledges a request, as it does on the server.
        userPostedThrough: channelUserPostedThrough(state.messages),
      })
    : [];
  const replyCount = summary?.replyCount ?? data?.replies.length ?? 0;

  // The thread opens at its latest reply and follows new ones while the reader is at the end.
  const following = useRef(true);
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (scroller && following.current) scroller.scrollTop = scroller.scrollHeight;
  }, [shownThrough]);

  const send = async (
    message: Pick<ChannelThreadPost, "content" | "attachments">,
    crossPost = alsoPostToChannel,
  ) => {
    following.current = true;
    await onPost({
      ...message,
      threadRootSequence: rootSequence,
      ...(crossPost ? { alsoPostToChannel: true } : {}),
    });
    setAlsoPostToChannel(false);
  };

  return (
    <ChannelPaneProvider
      value={{
        ...pane,
        inThread: true,
        reply: (agent) => composerRef.current?.reply(agent),
        // An answer is also sent to the channel, since only a message there answers a request.
        answer: (content) => {
          if (pane.answersRequest) return void send({ content }, true).catch(console.error);
          setAlsoPostToChannel(true);
          composerRef.current?.compose(content);
        },
        mention: () => composerRef.current?.mention(),
      }}
    >
      <section
        aria-label="Thread"
        style={style}
        className={cn(
          "relative flex h-full min-w-0 flex-col border-l bg-background",
          expanded ? cn(OVERLAY, docked && "@5xl/channel:col-[1/3]") : THREAD_PANE_CLASS[layout],
        )}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !event.defaultPrevented) onClose();
        }}
      >
        {!expanded && splitControls && (
          <ChannelThreadResizeHandle className={splitControls} onResize={setWidth} />
        )}
        <header
          className={cn(
            "flex items-center gap-1 border-b py-2 pr-2 pl-3",
            layout === "beside" &&
              "@3xl/channel:pr-[calc(5rem+var(--toybox-pane-actions-inset,0px))]",
          )}
        >
          <h2 className="px-1 font-semibold text-foreground">Thread</h2>
          {replyCount > 0 && (
            <span className="text-xs text-muted-foreground">
              {replyCount} {replyCount === 1 ? "reply" : "replies"}
            </span>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {splitControls && (
              <Button
                type="button"
                variant="ghost"
                size={expanded ? "icon-sm" : "sm"}
                className={cn("hidden", splitControls)}
                aria-label={expanded ? "Resize thread" : "Expand thread"}
                title={expanded ? "Resize thread" : "Expand thread"}
                onClick={() => onExpandedChange(!expanded)}
              >
                {expanded ? (
                  <PanelRightClose />
                ) : (
                  <>
                    <Maximize2 /> Expand thread
                  </>
                )}
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Close thread"
              title="Close thread"
              onClick={onClose}
            >
              <X />
            </Button>
          </div>
        </header>
        <ScrollableFade
          ref={scrollRef}
          axis="vertical"
          rootClassName="min-h-0 flex-1 bg-panel"
          onScroll={({ currentTarget: { scrollTop, scrollHeight, clientHeight } }) => {
            following.current = scrollHeight - scrollTop - clientHeight < 24;
          }}
        >
          <div className="@container space-y-5 px-4 py-4">
            {rows.map((row) => (
              <div key={row.key}>
                {row.divider && <TranscriptDivider {...row.divider} />}
                <TranscriptRowContent row={row} />
              </div>
            ))}
            {isError ? (
              <div role="alert" className="flex items-center justify-between gap-2 text-sm">
                <p className="text-muted-foreground">
                  {data ? "Couldn't refresh replies." : "Couldn't load replies."}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isFetching}
                  onClick={() => void refetch()}
                >
                  Retry
                </Button>
              </div>
            ) : !data ? (
              root ? (
                <p role="status" className="text-sm text-muted-foreground">
                  Loading replies…
                </p>
              ) : (
                <TranscriptSkeleton />
              )
            ) : null}
          </div>
        </ScrollableFade>
        <div className="shrink-0 border-t bg-background px-3 pt-3 md:pb-3">
          <ChannelComposer
            channel={entry}
            agents={{ lead: pane.lead, members: pane.members }}
            handleRef={composerRef}
            thread={{ rootSequence, alsoPostToChannel }}
            controls={
              <label className="inline-flex h-6 shrink-0 items-center gap-1.5 px-1 text-xs text-muted-foreground">
                <Checkbox
                  checked={alsoPostToChannel}
                  onCheckedChange={(checked) => setAlsoPostToChannel(checked === true)}
                />
                Also send to channel
              </label>
            }
            onSubmit={(message) => send(message)}
          />
        </div>
      </section>
    </ChannelPaneProvider>
  );
}
