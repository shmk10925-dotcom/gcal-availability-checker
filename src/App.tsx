import { useState, useEffect, useCallback } from "react";
import { useGoogleLogin } from "@react-oauth/google";
import { fetchAvailability } from "./calendar";
import type { Settings, DayAvailability, AvailabilityResult } from "./types";

const defaultSettings: Settings = {
  startDaysFromNow: 3,
  numberOfDays: 5,
  startHour: 9,
  startMinute: 0,
  endHour: 19,
  endMinute: 0,
  bufferMinutes: 60,
};

function timeLabel(h: number, m: number): string {
  return `${h}:${m.toString().padStart(2, "0")}`;
}

// Generate 30-min increments from 0:00 to 24:00
const TIME_OPTIONS: { h: number; m: number }[] = [];
for (let h = 0; h <= 23; h++) {
  TIME_OPTIONS.push({ h, m: 0 });
  TIME_OPTIONS.push({ h, m: 30 });
}
TIME_OPTIONS.push({ h: 24, m: 0 });

function timeToIndex(h: number, m: number): number {
  return h * 2 + (m >= 30 ? 1 : 0);
}

function indexToTime(idx: number): { h: number; m: number } {
  return TIME_OPTIONS[idx];
}

function formatResult(data: DayAvailability[]): string {
  return data
    .map((day) => {
      const slots = day.slots
        .map((s) => `${s.start}〜${s.end}`)
        .join("、");
      return `${day.label} ${slots}`;
    })
    .join("\n");
}

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings>(defaultSettings);
  const [result, setResult] = useState<AvailabilityResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Restore token from sessionStorage on mount
  useEffect(() => {
    const saved = sessionStorage.getItem("access_token");
    if (saved) setToken(saved);
  }, []);

  const login = useGoogleLogin({
    scope: "https://www.googleapis.com/auth/calendar.readonly",
    flow: "implicit",
    onSuccess: (tokenResponse) => {
      const accessToken = tokenResponse.access_token;
      sessionStorage.setItem("access_token", accessToken);
      setToken(accessToken);
      setError(null);
    },
    onError: (err) => {
      setError(`ログインに失敗しました: ${err.error_description ?? err.error ?? "不明なエラー"}`);
    },
  });

  const handleCheck = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    setResult(null);
    setCopied(false);

    try {
      const data = await fetchAvailability(token, settings);
      setResult(data);
    } catch (e) {
      if (e instanceof Error && e.message === "TOKEN_EXPIRED") {
        setToken(null);
        sessionStorage.removeItem("access_token");
        setError("セッションが切れました。再度ログインしてください。");
      } else {
        setError(e instanceof Error ? e.message : "エラーが発生しました");
      }
    } finally {
      setLoading(false);
    }
  }, [token, settings]);

  const handleCopy = useCallback(async () => {
    if (!result) return;
    await navigator.clipboard.writeText(formatResult(result.days));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [result]);

  const handleLogout = useCallback(() => {
    sessionStorage.removeItem("access_token");
    setToken(null);
    setResult(null);
    setError(null);
  }, []);

  if (!token) {
    return (
      <div style={styles.container}>
        <h1 style={styles.title}>空き時間チェッカー</h1>
        <p style={styles.subtitle}>
          Googleカレンダーから空き時間を自動取得します
        </p>
        {error && <p style={styles.error}>{error}</p>}
        <button style={styles.loginButton} onClick={() => login()}>
          Googleでログイン
        </button>
      </div>
    );
  }

  const startTimeIdx = timeToIndex(settings.startHour, settings.startMinute);
  const endTimeIdx = timeToIndex(settings.endHour, settings.endMinute);

  return (
    <div style={styles.container}>
      <div style={styles.header}>
        <h1 style={styles.title}>空き時間チェッカー</h1>
        <button style={styles.logoutButton} onClick={handleLogout}>
          ログアウト
        </button>
      </div>

      <div style={styles.settingsBox}>
        <div style={styles.settingRow}>
          <label style={styles.label}>
            何日後から表示：
            <strong>{settings.startDaysFromNow}日後</strong>
          </label>
          <input
            type="range"
            min={0}
            max={30}
            value={settings.startDaysFromNow}
            onChange={(e) =>
              setSettings((s) => ({
                ...s,
                startDaysFromNow: Number(e.target.value),
              }))
            }
            style={styles.slider}
          />
        </div>

        <div style={styles.settingRow}>
          <label style={styles.label}>
            表示日数：
            <strong>{settings.numberOfDays}日分</strong>
          </label>
          <input
            type="range"
            min={1}
            max={14}
            value={settings.numberOfDays}
            onChange={(e) =>
              setSettings((s) => ({
                ...s,
                numberOfDays: Number(e.target.value),
              }))
            }
            style={styles.slider}
          />
        </div>

        <div style={styles.settingRow}>
          <label style={styles.label}>
            開始時刻：
            <strong>
              {timeLabel(settings.startHour, settings.startMinute)}
            </strong>
          </label>
          <input
            type="range"
            min={0}
            max={TIME_OPTIONS.length - 2}
            value={startTimeIdx}
            onChange={(e) => {
              const idx = Number(e.target.value);
              const t = indexToTime(idx);
              setSettings((s) => {
                const newEndIdx = timeToIndex(s.endHour, s.endMinute);
                if (idx >= newEndIdx) return s;
                return { ...s, startHour: t.h, startMinute: t.m };
              });
            }}
            style={styles.slider}
          />
        </div>

        <div style={styles.settingRow}>
          <label style={styles.label}>
            終了時刻：
            <strong>{timeLabel(settings.endHour, settings.endMinute)}</strong>
          </label>
          <input
            type="range"
            min={1}
            max={TIME_OPTIONS.length - 1}
            value={endTimeIdx}
            onChange={(e) => {
              const idx = Number(e.target.value);
              const t = indexToTime(idx);
              setSettings((s) => {
                const newStartIdx = timeToIndex(s.startHour, s.startMinute);
                if (idx <= newStartIdx) return s;
                return { ...s, endHour: t.h, endMinute: t.m };
              });
            }}
            style={styles.slider}
          />
        </div>

        <div style={styles.settingRow}>
          <label style={styles.label}>
            バッファ時間：
            <strong>{settings.bufferMinutes}分</strong>
          </label>
          <input
            type="range"
            min={0}
            max={120}
            step={15}
            value={settings.bufferMinutes}
            onChange={(e) =>
              setSettings((s) => ({
                ...s,
                bufferMinutes: Number(e.target.value),
              }))
            }
            style={styles.slider}
          />
        </div>
      </div>

      <button
        style={{
          ...styles.checkButton,
          opacity: loading ? 0.6 : 1,
          cursor: loading ? "not-allowed" : "pointer",
        }}
        onClick={handleCheck}
        disabled={loading}
      >
        {loading ? "取得中..." : "空き時間を確認"}
      </button>

      {error && <p style={styles.error}>{error}</p>}

      {result && (
        <div style={styles.resultBox}>
          <p style={styles.debugInfo}>
            カレンダー数: {result.debug.calendarCount} / 予定数: {result.debug.eventCount}
            {result.debug.calendarIds.length > 0 && (
              <span> / ID: {result.debug.calendarIds.join(", ")}</span>
            )}
          </p>
          {result.days.length === 0 ? (
            <p style={styles.noResult}>空き時間が見つかりませんでした</p>
          ) : (
            <>
              <pre
                style={styles.resultText}
                onClick={handleCopy}
                title="クリックでコピー"
              >
                {formatResult(result.days)}
              </pre>
              <p style={styles.copyHint}>
                {copied ? "コピーしました！" : "↑ テキストをクリックでコピー"}
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  container: {
    maxWidth: 560,
    margin: "40px auto",
    padding: "0 20px",
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    color: "#000",
  },
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
  },
  title: {
    fontSize: 24,
    fontWeight: 700,
    margin: "0 0 8px",
  },
  subtitle: {
    color: "#555",
    margin: "0 0 24px",
  },
  loginButton: {
    padding: "12px 24px",
    fontSize: 16,
    backgroundColor: "#000",
    color: "#fff",
    border: "none",
    borderRadius: 6,
    cursor: "pointer",
  },
  logoutButton: {
    padding: "6px 14px",
    fontSize: 13,
    backgroundColor: "#fff",
    color: "#333",
    border: "1px solid #ccc",
    borderRadius: 4,
    cursor: "pointer",
  },
  settingsBox: {
    margin: "24px 0",
    padding: 20,
    border: "1px solid #ddd",
    borderRadius: 8,
  },
  settingRow: {
    marginBottom: 16,
  },
  label: {
    display: "block",
    fontSize: 14,
    marginBottom: 4,
  },
  slider: {
    width: "100%",
    cursor: "pointer",
  },
  checkButton: {
    width: "100%",
    padding: "12px",
    fontSize: 16,
    backgroundColor: "#000",
    color: "#fff",
    border: "none",
    borderRadius: 6,
    cursor: "pointer",
  },
  error: {
    color: "#c00",
    marginTop: 16,
    fontSize: 14,
  },
  resultBox: {
    marginTop: 24,
    padding: 20,
    border: "1px solid #ddd",
    borderRadius: 8,
  },
  resultText: {
    fontFamily: "inherit",
    fontSize: 14,
    lineHeight: 1.8,
    whiteSpace: "pre-wrap",
    margin: 0,
    cursor: "pointer",
    padding: 12,
    borderRadius: 6,
    backgroundColor: "#f5f5f5",
    transition: "background-color 0.15s",
  },
  noResult: {
    color: "#555",
    margin: 0,
  },
  debugInfo: {
    fontSize: 12,
    color: "#999",
    marginBottom: 12,
  },
  copyHint: {
    marginTop: 8,
    fontSize: 13,
    color: "#888",
    textAlign: "center" as const,
  },
};
