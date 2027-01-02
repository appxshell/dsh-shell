// The settings of a space: what it is, and what it has for the Bots that work in it, and for no others: tools that someone
// else made, and skills.

import type { McpServer } from "@appxshell/dsh-protocol/dsh";
import { type JSX, signal, View } from "nsh";
import { t } from "nsh/i18n";
import { AlertDialog, Button, Card, ListGroup, ListRow, Skeleton, Text } from "xshell-ui";

import type { Followed } from "../connection/follow";
import { inWords } from "../connection/trouble";
import { Column, Page } from "../home/Page";
import { pages } from "../home/places";
import { Section } from "../home/Section";
import { ChangeFolders, ChangeMembers, ChangeName } from "../spaces/ChangeSpace";
import { PutAway, PutAwayNote } from "../spaces/PutAway";
import { nameIn } from "../spaces/SpaceList";
import { contentsOf, removeServer, removeSkill, whyNot } from "./contents";

/** What the person is asked about before it goes. */
interface Leaving {
  title: string;
  remove: () => Promise<void>;
}

export function ContentsPage(props: { followed: Followed; id: string; onBack: () => void }) {
  // Both stay the same for as long as the page is there.
  const { followed, id } = props;
  const { now, trouble } = contentsOf(followed, id);
  const leaving = signal<Leaving | null>(null);
  const space = () => followed.spaces()?.find((one) => one.id === id);
  const title = () => t("contents.title", { space: nameIn(followed, id) });
  const isFixed = () => followed.trouble() !== undefined || trouble() !== undefined || space()?.archived !== false;

  const remove = async () => {
    try {
      await leaving()?.remove();
    } catch (error) {
      throw new Error(whyNot(error), { cause: error });
    }
  };
  const removal = (what: { title: string }, how: () => Promise<void>) => (
    <Button
      variant="ghost"
      label={t("computers.remove")}
      accessibilityLabel={t("contents.remove", { what: what.title })}
      disabled={isFixed()}
      onPress={() => leaving.set({ title: what.title, remove: how })}
    />
  );
  return (
    <Page title={title()} onBack={props.onBack}>
      <Column testID="contents">
        <If when={followed.trouble() === undefined ? trouble() : undefined}>
          {(why) => (
            <View accessibilityLiveRegion="polite">
              <Text tone="destructive">{inWords(why())}</Text>
            </View>
          )}
        </If>
        <If when={space()?.archived}>
          <PutAwayNote followed={followed} id={id} />
        </If>
        <If when={space()}>
          {(there) => (
            <If when={!there().archived}>
              <ChangeName followed={followed} space={there()} />
              <ChangeMembers followed={followed} space={there()} />
              <ChangeFolders followed={followed} space={there()} />
            </If>
          )}
        </If>
        <If when={now()} else={<Skeleton lines={3} />}>
          {(there) => (
            <>
              <Part
                title={t("contents.servers")}
                means={t("contents.servers_mean")}
                add={t("contents.add_server")}
                disabled={isFixed()}
                onAdd={() => pages.push({ name: "server", id })}
              >
                <If when={there().mcpServers.length > 0}>
                  <Card>
                    <ListGroup accessibilityLabel={t("contents.servers")}>
                      <Each of={there().mcpServers} key={(server) => server.id}>
                        {(server) => (
                          <ListRow
                            title={server().title}
                            subtitle={inOneLine(server())}
                            trailing={removal(server(), () => removeServer(followed.host, id, server().id))}
                          />
                        )}
                      </Each>
                    </ListGroup>
                  </Card>
                </If>
              </Part>
              <Part
                title={t("contents.skills")}
                means={t("contents.skills_mean")}
                add={t("contents.add_skill")}
                disabled={isFixed()}
                onAdd={() => pages.push({ name: "skill", id })}
              >
                <If when={there().skills.length > 0}>
                  <Card>
                    <ListGroup accessibilityLabel={t("contents.skills")}>
                      <Each of={there().skills} key={(skill) => skill.id}>
                        {(skill) => (
                          <ListRow
                            title={skill().title}
                            subtitle={skill().description}
                            trailing={removal(skill(), () => removeSkill(followed.host, id, skill().id))}
                            onPress={() => pages.push({ name: "skill", id, skill: skill() })}
                          />
                        )}
                      </Each>
                    </ListGroup>
                  </Card>
                </If>
              </Part>
            </>
          )}
        </If>
        <If when={space()?.archived === false}>
          <PutAway followed={followed} id={id} />
        </If>
      </Column>
      <AlertDialog
        testID="remove-question"
        open={leaving() !== null}
        onOpenChange={() => leaving.set(null)}
        title={t("contents.remove_question", { what: leaving()?.title ?? "" })}
        description={t("contents.remove_means")}
        confirmLabel={t("computers.remove")}
        cancelLabel={t("computers.cancel")}
        destructive
        onConfirm={remove}
      />
    </Page>
  );
}

type PartProps = {
  title: string;
  means: string;
  /** What the button says that adds one. */
  add: string;
  disabled: boolean;
  onAdd: () => void;
  children?: JSX.Element;
};

function Part(props: PartProps) {
  return (
    <Section title={props.title} about={props.means}>
      {props.children}
      <View class="flex-row">
        <Button label={props.add} disabled={props.disabled} onPress={props.onAdd} />
      </View>
    </Section>
  );
}

/** How many tools it has, whether the person is asked before they are used, and where it is. */
function inOneLine({ at, tools, onlyReads }: McpServer): string {
  const count = t("contents.tools", { count: String(tools.length) });
  return [count, ...(onlyReads ? [] : [t("contents.asks_first")]), at.value].join(" · ");
}
