"use client";

import { TestSettings, type SettingsValue } from "@/components/TestSettings";
import { startAttempt } from "./actions";

type Props = {
  testId: string;
  defaultMinutes: number | null;
  marksCorrect: number;
  marksWrong: number;
  totalQuestions: number | null;
  wrongOnly?: { count: number; attemptNo: number } | null;
  disabled?: boolean;
};

export function StartPanel({ testId, ...rest }: Props) {
  async function onStart(value: SettingsValue) {
    await startAttempt({ testId, ...value });
  }
  return <TestSettings {...rest} onStart={onStart} />;
}
