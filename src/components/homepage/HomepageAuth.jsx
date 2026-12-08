"use client";

import Link from "next/link";
import { SignInButton, SignUpButton, UserButton, useAuth } from "@clerk/nextjs";

export function HomepageAccountNav({ primary }) {
  const { isSignedIn } = useAuth();
  return isSignedIn ? (
    <>
      <Link href="/workspace" className={primary}>Open Workspace</Link>
      <UserButton />
    </>
  ) : (
    <>
      <SignInButton mode="modal"><button type="button">Log in</button></SignInButton>
      <SignUpButton mode="modal"><button type="button" className={primary}>Sign up</button></SignUpButton>
    </>
  );
}

export function HomepageSignup({ children, className }) {
  const { isSignedIn } = useAuth();
  if (isSignedIn) return null;
  return (
    <SignUpButton mode="modal">
      <button type="button" className={className}>{children} <span aria-hidden="true">→</span></button>
    </SignUpButton>
  );
}
