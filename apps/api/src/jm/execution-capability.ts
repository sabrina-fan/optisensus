import type { PinnedModelInput } from '../mp-005-contract.ts'
import type { ModelInvocationView } from '../mp-005-views.ts'
import type { ModelGenerationOutput } from '../mp-005-generation.ts'
import type { JmGenerationRecord } from './generation-types.ts'

type Origin = NonNullable<JmGenerationRecord['origin']>

type Device = {
  readonly kind: 'user-device'
  readonly deviceId: string
  readonly origin: Origin
  readonly supportsCancel: boolean
}

type Managed = { readonly kind: 'managed'; readonly profileKey: string }

// Only an explicitly authorized device grant can extend the managed catalog.
export function discoverJmDevice(origin: Origin, grant?: Managed | Device): Device | null {
  if (grant?.kind !== 'user-device') return null
  const owner = grant.origin
  return owner.ownerNamespace === origin.ownerNamespace &&
    owner.actorId === origin.actorId &&
    owner.projectId === origin.projectId
    ? grant
    : null
}

export type JmDeviceOrder = Readonly<
  Pick<JmGenerationRecord, 'attemptId' | 'modelIdempotencyKey' | 'requestDigest' | 'budgetRequestKey'> & {
    origin: Origin
    taskId: string
    deviceId: string
  }
>

export type JmDeviceReceipt = Pick<ModelInvocationView, 'invocationId' | 'usageId' | 'status'> & {
  output: ModelGenerationOutput | null
}

// One atomic acceptance per namespace and model key. A different binding or payload must conflict.
type DevicePort = {
  readonly deviceId: string
  submit(order: JmDeviceOrder, input: PinnedModelInput): Promise<JmDeviceReceipt>
  cancel?(order: JmDeviceOrder): Promise<JmDeviceReceipt>
  lookup(order: JmDeviceOrder): Promise<JmDeviceReceipt>
}

export function bindJmDevice(
  grant: Device,
  order: JmDeviceOrder,
  port: DevicePort,
  mode: 'submit' | 'recover',
) {
  if (
    !discoverJmDevice(order.origin, grant) ||
    grant.deviceId !== order.deviceId ||
    port.deviceId !== order.deviceId
  )
    return null
  const cancel = grant.supportsCancel ? port.cancel?.bind(port) : undefined
  return {
    cancel: cancel ? () => cancel(order) : null,
    lookup: () => port.lookup(order),
    submit:
      mode === 'recover'
        ? null
        : async (input: PinnedModelInput) => {
            if (input.idempotencyKey !== order.modelIdempotencyKey)
              throw new Error('JM_DEVICE_ORDER_CONFLICT')
            return port.submit(order, input)
          },
  }
}
