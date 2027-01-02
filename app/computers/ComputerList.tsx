// The computers whose dsh this device can use: this one, and those it is paired with, each with its presence. Each can be
// taken off the list.

import { signal, View } from "nsh";
import { t } from "nsh/i18n";
import { type JoinedHost, Link } from "xshell-link-nsh";
import { AlertDialog, Button, Card, Icon, ListGroup, ListRow } from "xshell-ui";

import { failureInWords } from "./failures";
import { presenceInWords } from "./PresenceBadge";

type ComputerListProps = {
  /** This one, when the person uses its dsh. */
  here?: { status: string; selected: boolean; onSelect: () => void; onRemove: () => Promise<void> };
  /** As the accessor of `Link.hosts()` gives them. */
  computers: JoinedHost[];
  /** The `id` of the one that the app shows now. */
  selected?: string;
  /** Runs when the person picks one. */
  onSelect: (computer: JoinedHost) => void;
};

export function ComputerList(props: ComputerListProps) {
  const leaving = signal<JoinedHost | null>(null);
  const leavingHere = signal(false);
  const status = ({ presence }: JoinedHost) =>
    presence.state === "notPaired"
      ? `${presenceInWords(presence)}. ${t("computers.pair_again")}`
      : presenceInWords(presence);
  const remove = async () => {
    const computer = leaving();
    if (!computer) return;
    try {
      await Link.forget(computer.id);
    } catch (error) {
      throw new Error(failureInWords(error), { cause: error });
    }
  };
  return (
    <View>
      <Card>
        <ListGroup testID="computers">
          <If when={props.here}>
            {(here) => (
              <ListRow
                title={t("here.title")}
                subtitle={here().status}
                leading={<Icon name="monitor" tone="muted" />}
                trailing={
                  <Button
                    variant="ghost"
                    label={t("computers.remove")}
                    accessibilityLabel={t("computers.remove_computer", { computer: t("here.title") })}
                    onPress={() => leavingHere.set(true)}
                  />
                }
                selected={here().selected}
                onPress={() => here().onSelect()}
              />
            )}
          </If>
          <Each of={props.computers} key={(computer) => computer.id}>
            {(computer) => (
              <ListRow
                title={computer().name}
                subtitle={status(computer())}
                leading={<Icon name="monitor" tone="muted" />}
                trailing={
                  <Button
                    variant="ghost"
                    label={t("computers.remove")}
                    accessibilityLabel={t("computers.remove_computer", { computer: computer().name })}
                    onPress={() => leaving.set(computer())}
                  />
                }
                selected={props.selected === computer().id}
                onPress={() => props.onSelect(computer())}
              />
            )}
          </Each>
        </ListGroup>
      </Card>
      <AlertDialog
        testID="remove-question"
        open={leaving() !== null}
        onOpenChange={() => leaving.set(null)}
        title={t("computers.remove_question", { computer: leaving()?.name ?? "" })}
        description={t("computers.remove_means")}
        confirmLabel={t("computers.remove")}
        cancelLabel={t("computers.cancel")}
        destructive
        onConfirm={remove}
      />
      <AlertDialog
        testID="stop-question"
        open={leavingHere()}
        onOpenChange={() => leavingHere.set(false)}
        title={t("here.stop_question")}
        description={t("here.stop_means")}
        confirmLabel={t("here.stop")}
        cancelLabel={t("computers.cancel")}
        destructive
        onConfirm={() => props.here?.onRemove()}
      />
    </View>
  );
}
