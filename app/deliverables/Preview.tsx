// Shows a deliverable's file, as far as the app knows how. An agent made it, maybe from what a stranger wrote, so nothing
// in it is fetched from elsewhere, and a page runs shut in.

import { Image, List, resource, safeAreaInsets, Scroll, signal, View, WebView } from "nsh";
import { TextView } from "nsh/base";
import { t } from "nsh/i18n";
import { Button, Skeleton, Text } from "xshell-ui";

import { type Connection, HostError } from "../connection/index";
import { inWords } from "../connection/trouble";
import type { Version } from "./deliverables";
import { type Picture, picture, TooLarge, whole } from "./files";
import { type Look, lookOf } from "./kinds";
import { shutIn } from "./sandbox";

/** More text than this is slow to lay out, and nobody reads it here. */
const MOST_TEXT = 1 << 20;
const MOST_OF_A_PAGE = 10 << 20;
const MOST_OF_AN_IMAGE = 20 << 20;

/** A picture's address would say that the person reads this, and what it is made of, to whoever it names. */
const MARKDOWN = { html: false, images: false } as const;

type PreviewProps = { host: Connection; version: Version };

/** One version, for good. */
export function Preview(props: PreviewProps) {
  const { host, version } = props;
  const { url, name } = version;
  const look = lookOf(name);
  if (look.as === "nothing") return <Notice text={t("preview.none")} />;
  if (look.as === "pages") return <Pictures host={host} url={url} />;
  return <Whole host={host} url={url} look={look} />;
}

/** What the app reads itself. */
function Whole(props: { host: Connection; url: string; look: Exclude<Look, { as: "nothing" | "pages" }> }) {
  const { host, url, look } = props;
  const insets = safeAreaInsets();
  const content = resource(async () => {
    switch (look.as) {
      case "image":
        return `data:${look.type};base64,${(await whole(host, url, MOST_OF_AN_IMAGE)).toString("base64")}`;
      case "web":
        return shutIn((await whole(host, url, MOST_OF_A_PAGE)).toString("utf8"));
      case "markdown":
      case "text":
        return (await whole(host, url, MOST_TEXT)).toString("utf8");
    }
  });
  const shown = (text: string) => {
    switch (look.as) {
      case "image":
        return (
          <Image testID="image" src={text} class="max-w-full self-center" accessibilityLabel={t("preview.image")} />
        );
      case "web":
        return <WebView testID="web" html={text} incognito allowNavigation={[]} class="flex-1" />;
      case "markdown":
        return (
          <TextView
            class="text-(length:--text-body) leading-(--text-body--line-height)"
            markdown={text}
            options={MARKDOWN}
            links="open"
            selectable
          />
        );
      case "text":
        return (
          <Text mono selectable>
            {text}
          </Text>
        );
    }
  };
  return (
    <If when={content()} else={<Waiting error={content.error()} onAgain={() => content.refetch()} />}>
      {(text) =>
        look.as === "web" ? (
          shown(text())
        ) : (
          <Scroll class="flex-1" contentStyle={{ padding: 16, paddingBottom: 16 + insets().bottom }}>
            <View class="w-full max-w-3xl self-center">{shown(text())}</View>
          </Scroll>
        )
      }
    </If>
  );
}

/** A sheet of paper then takes about 770 points, a little more than in print. */
const ZOOM = 0.65;

/** The pages of a document, each read when the person gets near it. */
function Pictures(props: { host: Connection; url: string }) {
  const { host, url } = props;
  const insets = safeAreaInsets();
  const read = signal<Picture[]>([]);
  const count = signal(1);
  const error = signal<unknown>(undefined);
  let reading = false;

  const more = async () => {
    if (reading || read().length >= count()) return;
    reading = true;
    error.set(undefined);
    try {
      const page = await picture(host, url, read().length + 1);
      read.set([...read(), page]);
      count.set(page.pages);
    } catch (why) {
      error.set(why);
    }
    reading = false;
  };
  void more();
  return (
    <List
      testID="pages"
      class="bg-muted flex-1"
      contentStyle={{ padding: 16, paddingBottom: 16 + insets().bottom, gap: 12 }}
      each={read()}
      keyExtractor={(_, index) => String(index)}
      estimatedItemSize={800}
      onLoadMore={() => void more()}
      footer={
        <If when={read().length < count()}>
          <Waiting error={error()} onAgain={() => void more()} />
        </If>
      }
    >
      {(page, index) => (
        <Image
          src={page().src}
          // A small sheet isn't blown up to the width of a page.
          style={{ width: page().width * ZOOM }}
          class="max-w-full self-center"
          accessibilityLabel={t("preview.page", { page: String(index() + 1), pages: String(count()) })}
        />
      )}
    </List>
  );
}

/** Until there is something to show, or why there isn't. */
function Waiting(props: { error: unknown; onAgain: () => void }) {
  const why = () => {
    const { error } = props;
    if (error instanceof TooLarge) return { text: t("preview.too_large") };
    if (error instanceof HostError && error.name === "dshNoPreviewError") return { text: t("preview.none") };
    if (error instanceof HostError && error.name === "dshNoFileError") return { text: t("preview.gone") };
    return { text: inWords(error), again: true };
  };
  return (
    <If when={props.error !== undefined} else={<Skeleton lines={6} class="m-4" />}>
      <Notice text={why().text} onAgain={why().again ? props.onAgain : undefined} />
    </If>
  );
}

function Notice(props: { text: string; onAgain?: () => void }) {
  return (
    <View testID="notice" class="items-center gap-3 p-6" accessibilityLiveRegion="polite">
      <Text tone="muted" class="text-center">
        {props.text}
      </Text>
      <If when={props.onAgain}>{(again) => <Button label={t("preview.again")} onPress={again()} />}</If>
    </View>
  );
}
