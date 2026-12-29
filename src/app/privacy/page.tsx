import Link from "next/link";

export const metadata = { title: "Privacy" };

export default function PrivacyPage() {
  return (
    <article className="surface surface-pad mx-auto max-w-2xl space-y-4 text-sm leading-relaxed text-ink-soft">
      <h1 className="page-title">Privacy</h1>
      <p>Khagna is a card-rewards helper. This page says in plain words what it keeps and where your data can go.</p>

      <section>
        <h2 className="section-title">What is stored</h2>
        <ul className="mt-1 list-disc space-y-1 pl-5">
          <li>Your account (name, email, a password hash or the social sign-in you used).</li>
          <li>Your wallet: the cards you add, the <strong>last four digits only</strong>, balances, due dates, notes, sign-up bonus tracking, offers, transactions and card statements you enter or import. Bank accounts you add, with their balances, statements and transactions (last four digits only).</li>
          <li>Please never type a full card number, CVV or PIN anywhere. The app rejects obvious card numbers in card fields, but it cannot guarantee it everywhere.</li>
        </ul>
      </section>

      <section>
        <h2 className="section-title">Analytics</h2>
        <p>Public pages use Google Analytics to count visits. It is switched off on the wallet, settings and admin pages.</p>
      </section>

      <section>
        <h2 className="section-title">Community offers</h2>
        <p>Sharing one of your offers with the community is <strong>off by default</strong>. If you tick it, only the offer terms are shared, never your identity or notes. Note that a very specific targeted offer could still hint at who received it.</p>
      </section>

      <section>
        <h2 className="section-title">Reading statements, pages and screenshots with an AI model</h2>
        <p>This is optional and nothing is sent without your tick. When you use it, the pictures, PDF pages and page text you choose are sent through this server to an AI model: either the built-in one, where this site offers it (OpenCode Go, model shown on the page), or a provider you pick (OpenCode Go, OpenAI, Gemini, Anthropic or another endpoint) with <em>your own</em> API key. Your key is not stored on the server; it stays on your device. Long account and card numbers are cut out of text before it is sent, but pictures are sent as they are, so cover the card number and CVV. The provider handles what it receives under its own terms; do not send what you are not allowed to share. Khagna does not keep the text or pictures, only how many reads you used each day. You review everything before it is saved.</p>
        <p className="mt-2">If you ask for a written summary after a file import, only totals and subscription names are sent. If you ask for help with an unknown file layout, only the column names and three rows are sent.</p>
      </section>

      <section>
        <h2 className="section-title">Backups</h2>
        <p>You can export your wallet to a file or to your own Google Drive app folder. The backup is created on your device; the AI key is never included. Keep backup files private.</p>
      </section>

      <section>
        <h2 className="section-title">Delete your data</h2>
        <p>You can delete a card, all wallet data, or your whole account from <Link href="/settings" className="font-semibold text-brand-strong underline underline-offset-2">Settings</Link>.</p>
      </section>
    </article>
  );
}
