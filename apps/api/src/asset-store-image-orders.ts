import type { ConnectedBusinessClient } from '@optisensus/database'

export type ImageProof = { id: string; requestDigest: string }

export function imageOrderOperations(client: ConnectedBusinessClient) {
  return {
    imageOrder: (id: string) => client.imageOrderBinding.findUnique({ where: { id } }),
    async claimImageOrder(proof: ImageProof, metered: boolean) {
      const result = await client.imageOrderBinding.createMany({
        data: [{ ...proof, metered }],
        skipDuplicates: true,
      })
      if (result.count === 1) return true
      // 尚未放行的原请求可以重新核查。放行仍由下面的条件更新选出唯一提交者。
      const pending = await client.imageOrderBinding.findFirst({
        where: { ...proof, metered, ready: false, invocationId: null },
        select: { id: true },
      })
      return pending !== null
    },
    async enableImageOrder(proof: ImageProof) {
      const result = await client.imageOrderBinding.updateMany({
        where: { ...proof, ready: false },
        data: { ready: true },
      })
      return result.count === 1
    },
    async confirmImageOrder(proof: ImageProof, invocationId: string) {
      const result = await client.imageOrderBinding.updateMany({
        where: { ...proof, ready: true, OR: [{ invocationId: null }, { invocationId }] },
        data: { invocationId },
      })
      return result.count === 1
    },
  }
}
