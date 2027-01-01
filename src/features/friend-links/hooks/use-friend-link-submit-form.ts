import { standardSchemaResolver } from "@hookform/resolvers/standard-schema";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useCaptcha } from "@/components/common/captcha";
import { m } from "@/paraglide/messages";
import type { SubmitFriendLinkInput } from "../friend-links.schema";
import { createSubmitFriendLinkSchema } from "../friend-links.schema";
import { useFriendLinks } from "./use-friend-links";

export function useFriendLinkSubmitForm(
  initial?: SubmitFriendLinkInput,
  onSubmitted?: () => void,
) {
  const { submit, isSubmitting } = useFriendLinks();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const {
    isPending: captchaPending,
    reset: resetCaptcha,
    captchaProps,
  } = useCaptcha("friend-link");
  const form = useForm<SubmitFriendLinkInput>({
    resolver: standardSchemaResolver(createSubmitFriendLinkSchema()),
    defaultValues: initial ?? {
      siteName: "",
      siteUrl: "",
      description: "",
      logoUrl: "",
    },
  });
  const handleSubmit = async (data: SubmitFriendLinkInput) => {
    setSubmitError(null);
    try {
      await submit(data);
      onSubmitted?.();
    } catch (error) {
      const code =
        error && typeof error === "object" && "code" in error
          ? error.code
          : undefined;
      setSubmitError(
        code === "DUPLICATE_URL"
          ? m.friend_links_toast_submit_duplicate()
          : code === "NAME_REQUIRED"
            ? m.friend_apply_name_required()
            : code === "INVALID_STATE" || code === "NOT_FOUND"
              ? m.friend_apply_conflict()
              : m.friend_apply_failed(),
      );
    } finally {
      resetCaptcha();
    }
  };
  return {
    register: form.register,
    errors: form.formState.errors,
    handleSubmit: form.handleSubmit(handleSubmit),
    isSubmitting: isSubmitting || form.formState.isSubmitting,
    captchaPending,
    captchaProps,
    submitError,
    logoUrl: form.watch("logoUrl") || "",
  };
}
