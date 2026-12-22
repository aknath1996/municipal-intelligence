import { NextResponse } from "next/server";
import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { isClerkConfigured } from "@/lib/auth";

// App pages require sign-in. API routes verify the session themselves and
// answer with JSON 401s instead of redirects.
const isProtectedPage = createRouteMatcher(["/feed(.*)", "/leads(.*)", "/pipeline(.*)", "/settings(.*)", "/permits(.*)", "/digest(.*)", "/onboarding(.*)", "/admin(.*)"]);
const isSampleMode = process.env.NEXT_PUBLIC_DATA_SOURCE !== "api";

const passthrough = () => NextResponse.next();

export default isClerkConfigured
  ? clerkMiddleware(async (auth, request) => {
      if (!isSampleMode && isProtectedPage(request)) await auth.protect();
    })
  : passthrough;

export const config = {
  matcher: ["/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)", "/(api|trpc)(.*)"],
};
