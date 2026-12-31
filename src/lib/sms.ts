const SMSGATE_API_BASE = process.env.SMSGATE_API_BASE || "https://sms-api.m2hio.in";

export async function sendSms(phone: string, message: string): Promise<boolean> {
  const login = process.env.SMSGATE_LOGIN?.trim();
  const password = process.env.SMSGATE_PASSWORD?.trim();
  if (!login || !password) {
    return false;
  }

  try {
    const response = await fetch(
      `${SMSGATE_API_BASE}/api/3rdparty/v1/message`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Basic ${Buffer.from(`${login}:${password}`).toString("base64")}`,
        },
        body: JSON.stringify({
          textMessage: { text: message },
          phoneNumbers: [phone],
        }),
        signal: AbortSignal.timeout(10000),
      }
    );
    return response.ok;
  } catch {
    return false;
  }
}

export function isPlaceholderEmail(email: string): boolean {
  return /^phone_\d+@subdns\.m2hio\.in$/.test(email);
}
