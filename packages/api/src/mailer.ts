export type Mailer = {
  sendSignInCode(message: { to: string; code: string }): Promise<void>;
};

export type MemoryMailer = Mailer & {
  lastCode(email: string): string | undefined;
};

export function memoryMailer(): MemoryMailer {
  const inbox = new Map<string, string>();
  return {
    async sendSignInCode({ to, code }) {
      inbox.set(to, code);
    },
    lastCode(email) {
      return inbox.get(email.trim().toLowerCase());
    },
  };
}

export function resendMailer(config: { apiKey: string; from: string }): Mailer {
  return {
    async sendSignInCode({ to, code }) {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          from: config.from,
          to,
          subject: "Your sign-in code",
          text: `Your sign-in code is ${code}. It expires in 10 minutes.`,
        }),
      });
      if (!response.ok) {
        throw new Error(`mailer failed: ${response.status}`);
      }
    },
  };
}

export function consoleMailer(): Mailer {
  return {
    async sendSignInCode({ to, code }) {
      console.log(`sign-in code for ${to}: ${code}`);
    },
  };
}

export function mailerFromEnv(env: { RESEND_API_KEY?: string; MAIL_FROM?: string } = Deno.env.toObject()): Mailer {
  const apiKey = env.RESEND_API_KEY;
  const from = env.MAIL_FROM;
  if (apiKey && from) {
    return resendMailer({ apiKey, from });
  }
  return consoleMailer();
}
