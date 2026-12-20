import { useMutation, useQueryClient } from "@tanstack/react-query";
import { aiUsersCopy } from "@/features/ai-users/ai-users-copy";
import { handleORPCError } from "@/lib/orpc/error-handler";
import { orpc, orpcClient } from "@/lib/orpc";
import { getLocale } from "@/paraglide/runtime";
import { toast } from "@/lib/toast";

export function useAiUserActions() {
  const queryClient = useQueryClient();
  const copy = aiUsersCopy(getLocale());

  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: orpc.aiUsers.list.key() }),
      queryClient.invalidateQueries({ queryKey: orpc.aiUsers.banLog.key() }),
    ]);

  const onError = (error: unknown) => {
    handleORPCError(error, {
      defined: {
        USER_NOT_FOUND: () => toast.error(copy.userNotFound),
        CANNOT_BAN_ADMIN: () => toast.error(copy.cannotBanAdmin),
      },
      fallback: () => toast.error(copy.actionError),
    });
  };

  const banMutation = useMutation({
    mutationFn: (input: { userId: string; reason: string }) =>
      orpcClient.aiUsers.ban(input),
    onSuccess: async (result) => {
      await invalidate();
      toast.success(result.emailSkipped ? copy.banDoneNoEmail : copy.banDone);
    },
    onError,
  });

  const unbanMutation = useMutation({
    mutationFn: (input: { userId: string; sendEmail: boolean }) =>
      orpcClient.aiUsers.unban(input),
    onSuccess: async () => {
      await invalidate();
      toast.success(copy.unbanDone);
    },
    onError,
  });

  return {
    banUser: banMutation.mutateAsync,
    unbanUser: unbanMutation.mutateAsync,
    isBanning: banMutation.isPending,
    isUnbanning: unbanMutation.isPending,
  };
}
