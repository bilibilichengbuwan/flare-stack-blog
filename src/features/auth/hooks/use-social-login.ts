import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { usePreviousLocation } from "@/hooks/use-previous-location";
import { getAuthClient } from "@/lib/auth/auth-client";
import { getSocialLoginAuthErrorMessage } from "@/lib/auth/auth-errors";
import { orpc } from "@/lib/orpc";
import { m } from "@/paraglide/messages";
import { normalizeRedirectUrl } from "./normalize-redirect-url";

interface UseSocialLoginOptions {
  redirectTo?: string;
}

export function useSocialLogin(options: UseSocialLoginOptions) {
  const { redirectTo } = options;

  const [loadingProvider, setLoadingProvider] = useState<
    "github" | "google" | null
  >(null);
  const isLoading = loadingProvider !== null;
  // Google shows only once its OAuth client is configured server-side.
  const google = useQuery({
    ...orpc.auth.googleConfigured.queryOptions(),
    staleTime: 5 * 60_000,
  });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const previousLocation = usePreviousLocation();
  const callbackURL = normalizeRedirectUrl(redirectTo, previousLocation);

  const handleSocialLogin = async (provider: "github" | "google") => {
    if (isLoading) return;

    setLoadingProvider(provider);
    setErrorMessage(null);
    try {
      const { error } = await getAuthClient().signIn.social({
        provider,
        errorCallbackURL: `${window.location.origin}/login`,
        callbackURL,
      });
      if (error)
        setErrorMessage(
          getSocialLoginAuthErrorMessage(error) ?? m.auth_error_default_desc(),
        );
    } catch {
      setErrorMessage(m.auth_error_default_desc());
    } finally {
      setLoadingProvider(null);
    }
  };

  return {
    isLoading,
    loadingProvider,
    googleConfigured: google.data?.googleConfigured === true,
    errorMessage,
    turnstilePending: false,
    handleGithubLogin: () => handleSocialLogin("github"),
    handleGoogleLogin: () => handleSocialLogin("google"),
  };
}
