import Link from "next/link";
import { Wallet } from "lucide-react";

export default function SignInPrompt({ text = "Sign in to keep your cards, offers and spending in one private wallet." }: { text?: string }) {
  return (
    <div className="surface surface-pad mx-auto flex max-w-md flex-col items-center text-center">
      <span className="icon-tile h-12 w-12" aria-hidden><Wallet size={22} /></span>
      <h2 className="section-title mt-3">Your wallet</h2>
      <p className="page-sub max-w-xs">{text}</p>
      <Link href="/signin" className="btn btn-primary mt-4">Sign in</Link>
    </div>
  );
}
