import { DurableObject } from "cloudflare:workers";
// Publishing invalidates public cache entries by reason, and an entry only
// takes part once its module has registered it. The fetch side registers
// every entry through the oRPC router's imports, but this Durable Object's
// module graph reaches only the Posts service, so the Categories and Tags
// lists (both invalidated by post.published) were never invalidated here
// and stayed stale until their TTL. Register every entry the way the
// router does.
import "@/features/categories/categories.cache";
import "@/features/config/config.cache";
import "@/features/friend-links/friend-links.cache";
import "@/features/moments/moments.cache";
import "@/features/tags/tags.cache";
import * as PostService from "@/features/posts/services/posts.service";
import { getDb, withTidbRequestScope } from "@/lib/db";

/**
 * Serializes publishing per Post. Saves do not pass through here, so a stated
 * saveToken is enforced by publishPost's conditional write, not by this lock.
 */
export class PostPublisher extends DurableObject {
  async publish(postId: number, saveToken?: string) {
    return withTidbRequestScope(() =>
      PostService.publishPost(this.serviceContext(), {
        id: postId,
        saveToken,
      }),
    );
  }

  async unpublish(postId: number) {
    return withTidbRequestScope(() =>
      PostService.unpublishPost(this.serviceContext(), { id: postId }),
    );
  }

  private serviceContext() {
    return {
      env: this.env,
      db: getDb(this.env),
      executionCtx: this.ctx as unknown as ExecutionContext,
    };
  }
}
