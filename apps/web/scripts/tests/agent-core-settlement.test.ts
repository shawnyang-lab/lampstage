import assert from "node:assert/strict";
import test from "node:test";
import type { Reservation, SlotEvidence } from "../../lib/agent/contracts";
import { allocateSlots, applySlotEvidence } from "../../lib/agent/settlement";
import { reservationHeld, reservationUnresolved } from "../../lib/agent/policy";

const reservation = (): Reservation => ({ runId: "run", userId: "user", approvalId: "approval", attemptId: "parent",
  unit: "image_credit", reservedAmount: 4, settledAmount: 0, releasedAmount: 0, status: "reserved", settlementBasis: null });

test("同一父预留 2 成功 1 退款 1 unknown 仅释放已确认的一份", () => {
  let budget = reservation();
  const slots = allocateSlots(budget, [1, 2, 3, 4].map(i => ({ slotAttemptId: `slot-${i}`, amount: 1 })));
  const evidence: SlotEvidence[] = [
    { slotAttemptId: "slot-1", kind: "final", settledAmount: 1, releasedAmount: 0, reference: "success-1" },
    { slotAttemptId: "slot-2", kind: "final", settledAmount: 1, releasedAmount: 0, reference: "success-2" },
    { slotAttemptId: "slot-3", kind: "final", settledAmount: 0, releasedAmount: 1, reference: "refund-3" },
    { slotAttemptId: "slot-4", kind: "unknown", reference: "unknown-4" },
  ];
  for (const item of evidence) {
    const applied = applySlotEvidence(budget, slots, item);
    budget = applied.reservation;
    slots[slots.findIndex(slot => slot.slotAttemptId === item.slotAttemptId)] = applied.slot;
  }
  assert.equal(budget.reservedAmount, 4);
  assert.equal(budget.settledAmount, 2);
  assert.equal(budget.releasedAmount, 1);
  assert.equal(reservationUnresolved(budget), 1);
  assert.equal(reservationHeld(budget), 3);
  const repeated = applySlotEvidence(budget, slots, evidence[2]);
  assert.equal(repeated.changed, false);
  assert.deepEqual(repeated.reservation, budget);
  assert.throws(() => applySlotEvidence(budget, slots,
    { slotAttemptId: "slot-3", kind: "final", settledAmount: 1, releasedAmount: 0, reference: "late-success" }), /settlement_conflict/);
});

test("slot 份额必须完整覆盖上界，且结算不得跨父尝试或超出份额", () => {
  const budget = reservation();
  assert.throws(() => allocateSlots(budget, [{ slotAttemptId: "one", amount: 3 }]), /invalid_slot_allocation/);
  assert.throws(() => allocateSlots(budget, [{ slotAttemptId: "one", amount: 2 }, { slotAttemptId: "one", amount: 2 }]), /invalid_slot_allocation/);
  const slots = allocateSlots(budget, [{ slotAttemptId: "one", amount: 4 }]);
  assert.throws(() => applySlotEvidence(budget, slots,
    { slotAttemptId: "one", kind: "final", settledAmount: 5, releasedAmount: 0, reference: "over" }), /invalid_settlement/);
  assert.throws(() => applySlotEvidence(budget, [{ ...slots[0], attemptId: "other" }],
    { slotAttemptId: "one", kind: "unknown", reference: "cross" }), /invalid_slot_allocation/);
});
