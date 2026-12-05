"use client";

import { SignInButton } from "@clerk/nextjs";

// Construct Clerk's single button child on the client side of the RSC boundary.
export default function LandingSignInButton({ className, children }) {
  return <SignInButton mode="modal"><button type="button" className={className}>{children}</button></SignInButton>;
}
