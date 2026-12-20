import { expect, it } from "vitest";
import {
  COMMENT_BODY_MAX_LENGTH,
  CreateCommentInputSchema,
  CreateMomentCommentInputSchema,
  GetRootCommentsResponseSchema,
} from "./comments.schema";

it("caps the comment body length on posts and moments", () => {
  const atCap = "a".repeat(COMMENT_BODY_MAX_LENGTH);
  const overCap = "a".repeat(COMMENT_BODY_MAX_LENGTH + 1);
  expect(
    CreateCommentInputSchema.safeParse({ postId: 1, content: atCap }).success,
  ).toBe(true);
  expect(
    CreateCommentInputSchema.safeParse({ postId: 1, content: overCap }).success,
  ).toBe(false);
  expect(
    CreateMomentCommentInputSchema.safeParse({ momentId: 1, content: overCap })
      .success,
  ).toBe(false);
});

it("keeps author internals out of the public comment shape", () => {
  const parsed = GetRootCommentsResponseSchema.parse({
    items: [
      {
        id: 1,
        content: "hi",
        rootId: null,
        replyToCommentId: null,
        status: "published",
        postId: 1,
        momentId: null,
        userId: "author",
        handledAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
        user: {
          id: "author",
          name: "Author",
          image: null,
          role: "admin",
          mutedAt: new Date(),
          isAdmin: true,
          muted: true,
        },
        replyCount: 0,
        replies: [],
      },
    ],
    total: 1,
    viewerMuted: false,
  });

  expect(parsed.items[0]).not.toHaveProperty("userId");
  expect(parsed.items[0]).not.toHaveProperty("handledAt");
  expect(parsed.items[0].user).toEqual({
    id: "author",
    name: "Author",
    image: null,
    isAdmin: true,
    muted: true,
  });
});
