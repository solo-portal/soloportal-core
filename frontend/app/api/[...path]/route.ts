import { NextRequest, NextResponse } from "next/server";

const getBackendOrigin = () =>
  (
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://127.0.0.1:8001"
  ).replace(/\/$/, "");

async function proxyToBackend(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  const targetUrl = `${getBackendOrigin()}/api/${path.join("/")}${request.nextUrl.search}`;

  const forwardHeaders = new Headers();
  const headerAllowlist = [
    "authorization",
    "content-type",
    "cookie",
    "accept",
    "user-agent",
    "x-requested-with",
  ];
  for (const name of headerAllowlist) {
    const val = request.headers.get(name);
    if (val) forwardHeaders.set(name, val);
  }

  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    forwardHeaders.set("x-forwarded-for", forwardedFor);
  }
  const realIp = request.headers.get("x-real-ip");
  if (realIp) {
    forwardHeaders.set("x-real-ip", realIp);
  }

  const method = request.method.toUpperCase();
  const hasBody = method !== "GET" && method !== "HEAD";
  const body = hasBody ? await request.arrayBuffer() : undefined;

  let upstream: Response;
  try {
    upstream = await fetch(targetUrl, {
      method,
      headers: forwardHeaders,
      body: hasBody && body && body.byteLength > 0 ? body : undefined,
      redirect: "manual",
      cache: "no-store",
    });
  } catch {
    return NextResponse.json(
      { detail: "امکان برقراری ارتباط با سرور وجود ندارد. لطفاً چند لحظه بعد دوباره تلاش کنید." },
      { status: 502 }
    );
  }

  const responseHeaders = new Headers();
  const passThroughHeaders = [
    "content-type",
    "content-disposition",
    "cache-control",
    "retry-after",
    "www-authenticate",
  ];
  for (const name of passThroughHeaders) {
    const val = upstream.headers.get(name);
    if (val) responseHeaders.set(name, val);
  }

  // انتقال کامل تمامی هدرهای Set-Cookie (کوکی‌های HttpOnly دسترسی و رفرش) به مرورگر
  const setCookies =
    typeof upstream.headers.getSetCookie === "function"
      ? upstream.headers.getSetCookie()
      : [];
  for (const cookie of setCookies) {
    responseHeaders.append("set-cookie", cookie);
  }

  const responseBody = method === "HEAD" ? null : await upstream.arrayBuffer();
  return new NextResponse(responseBody, {
    status: upstream.status,
    headers: responseHeaders,
  });
}

export const GET = proxyToBackend;
export const POST = proxyToBackend;
export const PUT = proxyToBackend;
export const PATCH = proxyToBackend;
export const DELETE = proxyToBackend;
export const OPTIONS = proxyToBackend;
export const HEAD = proxyToBackend;
