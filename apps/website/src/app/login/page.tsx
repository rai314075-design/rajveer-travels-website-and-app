import AuthFormPanel from "@/components/AuthFormPanel";

const ERROR_MESSAGES: Record<string, string> = {
  session_expired:
    "Your sign-in link has expired or was already used. Please try logging in again.",
  access_denied: "Sign-in was cancelled. Please try again.",
};

const LOGIN_MESSAGES: Record<string, string> = {
  login_required: "Please login first to search and book buses.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams?: { error?: string; returnTo?: string; message?: string };
}) {
  const errorCode = searchParams?.error;
  const errorMessage = errorCode ? ERROR_MESSAGES[errorCode] : LOGIN_MESSAGES[searchParams?.message ?? ""];

  return (
    <AuthFormPanel initialMode="login" initialError={errorMessage} returnTo={searchParams?.returnTo} />
  );
}
