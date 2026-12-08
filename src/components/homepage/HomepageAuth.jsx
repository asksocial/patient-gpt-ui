"use client";

import Link from "next/link";
import { SignInButton, SignUpButton, UserButton, useAuth } from "@clerk/nextjs";

export function HomepageAccountNav({ primary, signedInLabel = "Open workspace" }) {
  const { isSignedIn } = useAuth();
  return isSignedIn ? (
    <>
      <Link href="/workspace" className={primary}>{signedInLabel}</Link>
      <UserButton />
    </>
  ) : (
    <>
      <HomepageLogin>Log in</HomepageLogin>
      <SignUpButton mode="modal"><button type="button" className={primary}>Sign up</button></SignUpButton>
    </>
  );
}

export function HomepageLogin({ children }) {
  const { isSignedIn } = useAuth();
  return isSignedIn ? <Link href="/workspace">Open workspace</Link> : (
    <SignInButton mode="modal"><button type="button">{children}</button></SignInButton>
  );
}

export function HomepageSignup({ children, className, workspaceLabel, hideWhenSignedIn = false }) {
  const { isSignedIn } = useAuth();
  if (isSignedIn) {
    if (hideWhenSignedIn) return null;
    return <Link href="/workspace" className={className}>{workspaceLabel} <span aria-hidden="true">→</span></Link>;
  }
  return (
    <SignUpButton mode="modal">
      <button type="button" className={className}>{children} <span aria-hidden="true">→</span></button>
    </SignUpButton>
  );
}
