// What the models have cost lately, and on which days. An estimate, and the page says so.

import { type ListSpendingResponse, ListSpendingResponseSchema, type Spending } from "@appxshell/dsh-protocol/dsh";
import { fromJson } from "@bufbuild/protobuf";
import { effect, signal, View } from "nsh";
import { t } from "nsh/i18n";
import { Card, Link, ListGroup, ListRow, shortDate, Skeleton, Text } from "xshell-ui";

import { type Followed, LENIENT } from "../connection/follow";
import { inWords } from "../connection/trouble";
import { Column, Page } from "../home/Page";
import { Section } from "../home/Section";
import { costOf } from "./cost";

/** Where DeepSeek tells an account what it was really charged. */
const BILL = "https://platform.deepseek.com/usage";
const DAY = 86_400_000;
/** As many days as the page goes back. */
const LATELY = 30;

export function SpendingPage(props: { followed: Followed; onBack: () => void }) {
  const { host, opened, tasks, trouble } = props.followed;
  const read = signal<ReturnType<typeof inDays> | undefined>(undefined);
  const unread = signal<unknown>(undefined);
  const readAgain = async () => {
    try {
      read.set(inDays(fromJson(ListSpendingResponseSchema, await host.call("ListSpending", {}), LENIENT)));
      unread.set(undefined);
    } catch (error) {
      unread.set(error);
    }
  };
  effect(() => {
    // A task that is told of anew has cost something more.
    if (opened() > 0 && tasks().length >= 0) void readAgain();
  });
  return (
    <Page title={t("spending.title")} onBack={props.onBack}>
      <Column testID="spending">
        <Text tone="muted">{t("spending.means")}</Text>
        <If when={trouble() === undefined ? unread() : undefined}>
          {(why) => (
            <View accessibilityLiveRegion="polite">
              <Text tone="destructive">{inWords(why())}</Text>
            </View>
          )}
        </If>
        <If when={read()} else={<Skeleton lines={3} />}>
          {(days) => (
            <>
              <Card>
                <ListGroup accessibilityLabel={t("spending.title")}>
                  <Cost what={t("spending.today")} days={days().lately.filter(({ ago }) => ago === 0)} />
                  <Cost what={t("spending.week")} days={days().lately.filter(({ ago }) => ago < 7)} />
                  <Cost what={t("spending.month")} days={days().lately} />
                </ListGroup>
              </Card>
              <If when={days().lately.length > 0}>
                <Section title={t("spending.by_day")}>
                  <Card>
                    <ListGroup accessibilityLabel={t("spending.by_day")}>
                      <Each of={days().lately} key={({ day }) => day}>
                        {(one) => <Cost what={shortDate(one().day)} days={[one()]} />}
                      </Each>
                    </ListGroup>
                  </Card>
                </Section>
              </If>
              <View class="items-start gap-2">
                <Text role="detail" tone="muted">
                  {t("spending.estimate", { date: shortDate(days().pricesOf) })}
                </Text>
                <Link label={t("spending.bill")} href={BILL} external />
              </View>
            </>
          )}
        </If>
      </Column>
    </Page>
  );
}

interface Day {
  day: string;
  /** How many days ago it was, where the host is. */
  ago: number;
  spent: Spending;
}

/** The days that the page is about, of all that the host has counted. */
function inDays({ days, today, pricesOf }: ListSpendingResponse) {
  const ago = (day: string) => Math.round((Date.parse(today) - Date.parse(day)) / DAY);
  const lately = days.flatMap(({ day, spent }) => (spent && ago(day) < LATELY ? [{ day, ago: ago(day), spent }] : []));
  return { lately, pricesOf };
}

function Cost(props: { what: string; days: Day[] }) {
  const cost = () => {
    const spent = props.days.map((day) => day.spent);
    const sum = (currency: "cny" | "usd") => spent.reduce((total, one) => total + one[currency], 0);
    return costOf({ cny: sum("cny"), usd: sum("usd"), incomplete: spent.some(({ incomplete }) => incomplete) });
  };
  return <ListRow title={props.what} trailing={<Text tone="muted">{cost()}</Text>} />;
}
