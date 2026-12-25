import { standardSchemaResolver } from "@hookform/resolvers/standard-schema";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { toast } from "@/lib/toast";
import { getAuthClient } from "@/lib/auth/auth-client";
import { getPasswordAuthErrorMessage } from "@/lib/auth/auth-errors";
import { orpc, orpcClient } from "@/lib/orpc";
import { m } from "@/paraglide/messages";

const createSchema = (hasPassword: boolean) =>
  z
    .object({
      currentPassword: hasPassword
        ? z.string().min(1, m.login_validation_password())
        : z.string().optional(),
      newPassword: z.string().min(8, m.reset_validation_min()).max(128),
      confirmPassword: z.string(),
    })
    .refine((data) => data.newPassword === data.confirmPassword, {
      message: m.reset_validation_mismatch(),
      path: ["confirmPassword"],
    });

type Schema = z.infer<ReturnType<typeof createSchema>>;

export function usePasswordSettings() {
  const queryClient = useQueryClient();
  const status = useQuery({
    ...orpc.auth.passwordStatus.queryOptions(),
    staleTime: 60_000,
  });
  const hasPassword = status.data?.hasPassword;

  const form = useForm<Schema>({
    resolver: standardSchemaResolver(createSchema(hasPassword === true)),
  });

  const mutation = useMutation({
    mutationFn: async (data: Schema) => {
      if (hasPassword) {
        const { error } = await getAuthClient().changePassword({
          currentPassword: data.currentPassword ?? "",
          newPassword: data.newPassword,
          // Other devices keep no session on the old password.
          revokeOtherSessions: true,
        });
        if (error) {
          throw new Error(
            getPasswordAuthErrorMessage(error) ?? m.auth_error_default_desc(),
          );
        }
        return;
      }
      await orpcClient.auth.setPassword({ newPassword: data.newPassword });
    },
    onSuccess: () => {
      form.reset();
      queryClient.setQueryData(orpc.auth.passwordStatus.queryKey(), {
        hasPassword: true,
      });
      toast.success(
        hasPassword
          ? m.profile_password_change_success()
          : m.profile_password_set_success(),
      );
    },
    onError: (error) => {
      toast.error(
        error instanceof Error && error.message
          ? error.message
          : m.auth_error_default_desc(),
      );
    },
  });

  return {
    hasPassword,
    isLoading: status.isLoading,
    isError: status.isError,
    reload: () => void status.refetch(),
    register: form.register,
    errors: form.formState.errors,
    isSubmitting: mutation.isPending,
    handleSubmit: form.handleSubmit((data) => mutation.mutate(data)),
  };
}
