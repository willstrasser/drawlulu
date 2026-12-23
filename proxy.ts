import { NextResponse } from "next/server";

// All routes are public — authentication is handled per-route via iron-session.
export function proxy() {
  return NextResponse.next();
}

export const config = {
  matcher: [
    // .well-known/workflow/ carries Workflow's internal step and run calls;
    // the proxy must not intercept them.
    "/((?!_next|\\.well-known/workflow/|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
