// Something that a space is to do at set times, set up or changed by the person.

import { type Schedule, type Timing, TimingSchema } from "@appxshell/dsh-protocol/dsh";
import { create, equals } from "@bufbuild/protobuf";
import { type Signal, signal, View } from "nsh";
import { t } from "nsh/i18n";
import {
  Button,
  DateTimeInput,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  Select,
  Text,
  Textarea,
  ToggleGroup,
} from "xshell-ui";

import type { Followed } from "../connection/follow";
import { Column, Page } from "../home/Page";
import { openSpace } from "../home/places";
import { DEFAULT_SPACE, spaceName } from "../spaces/SpaceList";
import { change, LONGEST_TITLE, remove, runNow, setUp, whyNot } from "./schedules";
import { LAST_DAY, next, Repeat, tomorrow, week, when, zoneHere } from "./timing";

type SchedulePageProps = {
  followed: Followed;
  /** The one that is there already. */
  id?: string;
  /** The space that a new one is for, unless the person picks another. */
  spaceId?: string;
  onBack: () => void;
};

const WORKDAYS = [1, 2, 3, 4, 5];
const MORNING = "08:00";

/** What the form has before the person says anything else. */
const usual = (): Timing =>
  create(TimingSchema, {
    repeat: Repeat.DAILY,
    time: MORNING,
    date: tomorrow(),
    weekdays: WORKDAYS,
    dayOfMonth: 1,
    timeZone: zoneHere(),
  });

/** Only what its kind of repeat needs of what the form has. */
function timingFrom(form: Timing): Timing {
  const { repeat, time, timeZone, date, weekdays, dayOfMonth } = form;
  return create(TimingSchema, {
    repeat,
    time,
    timeZone,
    ...(repeat === Repeat.ONCE && { date }),
    ...(repeat === Repeat.WEEKLY && { weekdays: weekdays.toSorted((one, other) => one - other) }),
    ...(repeat === Repeat.MONTHLY && { dayOfMonth }),
  });
}

export function SchedulePage(props: SchedulePageProps) {
  // They stay the same for as long as the page is there.
  const { followed } = props;
  const { host, schedules, trouble } = followed;
  /** As it was when the page opened. */
  const before = schedules().find(({ id }) => id === props.id);
  const spaceId = signal(before?.spaceId ?? props.spaceId ?? DEFAULT_SPACE);
  const title = signal(before?.title ?? "");
  const instruction = signal(before?.instruction ?? "");
  const form = signal(formOf(before?.timing));
  const failure = signal("");
  const busy = signal(false);
  const now = () => schedules().find(({ id }) => id === props.id);
  const away = () => busy() || trouble() !== undefined;
  const complete = () =>
    title().trim() !== "" &&
    instruction().trim() !== "" &&
    (form().repeat !== Repeat.ONCE || form().date !== "") &&
    (form().repeat !== Repeat.WEEKLY || form().weekdays.length > 0);

  const doing = async (what: () => Promise<unknown>, done: () => void) => {
    failure.set("");
    busy.set(true);
    try {
      await what();
      done();
    } catch (error) {
      failure.set(whyNot(error, form()));
    }
    busy.set(false);
  };
  const save = () => {
    const timing = timingFrom(form());
    const words = { title: title().trim(), instruction: instruction().trim() };
    if (before === undefined) return doing(() => setUp(host, { spaceId: spaceId(), ...words, timing }), props.onBack);
    // One that an agent made by a rule of its own keeps it, unless the person says something else.
    const isOwn = timing.repeat === Repeat.UNSPECIFIED;
    const isNew = !isOwn && (before.timing === undefined || !equals(TimingSchema, timing, before.timing));
    return doing(() => change(host, { scheduleId: before.id, ...words, ...(isNew && { timing }) }), props.onBack);
  };
  return (
    <Page title={t(before === undefined ? "schedules.add" : "schedules.change")} onBack={props.onBack}>
      <Column testID="schedule">
        <Field disabled={busy()}>
          <FieldLabel>{t("schedules.name")}</FieldLabel>
          <Input
            testID="title"
            placeholder={t("schedules.name_example")}
            maxLength={LONGEST_TITLE}
            value={title()}
            onChange={({ value }) => title.set(value)}
          />
        </Field>
        <Field disabled={busy()}>
          <FieldLabel>{t("schedules.what")}</FieldLabel>
          <Textarea
            testID="instruction"
            placeholder={t("schedules.what_example")}
            minRows={3}
            maxRows={12}
            value={instruction()}
            onChange={({ value }) => instruction.set(value)}
          />
          <FieldDescription>{t("schedules.what_means")}</FieldDescription>
        </Field>
        <If when={before === undefined}>
          <Field disabled={busy()}>
            <FieldLabel>{t("schedules.where")}</FieldLabel>
            <Select
              testID="space"
              accessibilityLabel={t("schedules.where")}
              items={(followed.spaces() ?? [])
                .filter(({ archived }) => !archived)
                .map((space) => ({ value: space.id, label: spaceName(space) }))}
              value={spaceId()}
              onChange={({ value }) => spaceId.set(value ?? DEFAULT_SPACE)}
            />
          </Field>
        </If>
        <TimingFields form={form} own={before?.timing?.repeat === Repeat.UNSPECIFIED} disabled={busy()} />
        <If when={failure() !== ""}>
          <View accessibilityLiveRegion="polite">
            <Text tone="destructive">{failure()}</Text>
          </View>
        </If>
        <View class="flex-row flex-wrap gap-2">
          <Button variant="primary" label={t("contents.save")} disabled={!complete() || away()} onPress={save} />
          <If when={now()}>
            {(there) => <ForThisOne schedule={there()} disabled={away()} doing={doing} {...props} />}
          </If>
        </View>
        <If when={now()}>{(there) => <Text tone="muted">{next(there())}</Text>}</If>
      </Column>
    </Page>
  );
}

/** What can be done with one that is there. */
function ForThisOne(
  props: SchedulePageProps & {
    schedule: Schedule;
    disabled: boolean;
    doing: (what: () => Promise<unknown>, done: () => void) => Promise<void>;
  },
) {
  const { host } = props.followed;
  const run = () =>
    props.doing(
      () => runNow(host, props.schedule.id),
      // That is where its lead gets to work.
      () => openSpace(props.schedule.spaceId),
    );
  return (
    <>
      <Button label={t("schedules.run")} disabled={props.disabled} onPress={run} />
      <Button
        variant="destructive"
        label={t("schedules.delete")}
        disabled={props.disabled}
        onPress={() => props.doing(() => remove(host, props.schedule.id), props.onBack)}
      />
    </>
  );
}

/** What one is set to, and beside it what the fields begin with that it has no use for. */
function formOf(timing: Timing | undefined): Timing {
  const start = usual();
  if (timing === undefined) return start;
  return create(TimingSchema, {
    ...start,
    repeat: timing.repeat,
    time: timing.time || start.time,
    timeZone: timing.timeZone,
    date: timing.date || start.date,
    weekdays: timing.weekdays.length > 0 ? timing.weekdays : start.weekdays,
    dayOfMonth: timing.dayOfMonth || start.dayOfMonth,
  });
}

function TimingFields(props: { form: Signal<Timing>; own: boolean; disabled: boolean }) {
  const { form } = props;
  const set = (more: Partial<Pick<Timing, "repeat" | "time" | "date" | "weekdays" | "dayOfMonth">>) =>
    form.set(create(TimingSchema, { ...form(), ...more }));
  const repeats = () => [
    ...(props.own ? [{ value: String(Repeat.UNSPECIFIED), label: t("schedules.own_rule") }] : []),
    { value: String(Repeat.ONCE), label: t("schedules.once") },
    { value: String(Repeat.DAILY), label: t("schedules.daily") },
    { value: String(Repeat.WEEKLY), label: t("schedules.weekly") },
    { value: String(Repeat.MONTHLY), label: t("schedules.monthly") },
  ];
  const days = Array.from({ length: LAST_DAY }, (_, index) => ({
    value: String(index + 1),
    label: index + 1 === LAST_DAY ? t("schedules.last_day") : t("schedules.day", { day: String(index + 1) }),
  }));
  return (
    <Field disabled={props.disabled}>
      <FieldLabel>{t("schedules.when")}</FieldLabel>
      <View class="flex-row flex-wrap items-center gap-2">
        <View class="w-44">
          <Select
            testID="repeat"
            accessibilityLabel={t("schedules.when")}
            items={repeats()}
            value={String(form().repeat)}
            onChange={({ value }) => set({ repeat: Number(value) })}
          />
        </View>
        <If when={form().repeat === Repeat.ONCE}>
          <DateTimeInput
            testID="date"
            mode="date"
            accessibilityLabel={t("schedules.date")}
            value={form().date}
            onChange={({ value }) => set({ date: value })}
          />
        </If>
        <If when={form().repeat === Repeat.MONTHLY}>
          <View class="w-44">
            <Select
              testID="day"
              accessibilityLabel={t("schedules.date")}
              items={days}
              value={String(form().dayOfMonth)}
              onChange={({ value }) => set({ dayOfMonth: Number(value) })}
            />
          </View>
        </If>
        <If when={form().repeat !== Repeat.UNSPECIFIED}>
          <DateTimeInput
            testID="time"
            accessibilityLabel={t("schedules.time")}
            value={form().time}
            onChange={({ value }) => set({ time: value })}
          />
        </If>
      </View>
      <If when={form().repeat === Repeat.WEEKLY}>
        <ToggleGroup
          testID="weekdays"
          accessibilityLabel={t("schedules.weekdays")}
          multiple
          items={week().map(({ day, name }) => ({ value: String(day), label: name }))}
          value={form().weekdays.map(String)}
          onChange={({ value }) => set({ weekdays: value.map(Number) })}
        />
      </If>
      <FieldDescription testID="in-words">{when(timingFrom(form()))}</FieldDescription>
    </Field>
  );
}
