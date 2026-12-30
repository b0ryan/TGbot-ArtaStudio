/** @param {string} step */
export function parseStep(step = '') {
  if (!step) return { kind: 'none' };
  if (step === 'booking') return { kind: 'booking' };
  if (step === 'group') return { kind: 'group' };
  if (step === 'style') return { kind: 'style' };
  if (step === 'class') return { kind: 'class' };
  if (step === 'faq') return { kind: 'faq' };
  if (step === 'support') return { kind: 'support' };
  if (step === 'personal') return { kind: 'personal' };
  if (step === 'pname') return { kind: 'pname' };
  if (step === 'pgoal') return { kind: 'pgoal' };
  if (step === 'ptime') return { kind: 'ptime' };
  if (step === 'pvenue') return { kind: 'pvenue' };
  if (step === 'parea') return { kind: 'parea' };
  if (step === 'preview') return { kind: 'preview' };
  if (step === 'pay') return { kind: 'pay' };
  if (step === 'await_photo') return { kind: 'await_photo' };
  const [head, ...rest] = step.split(':');
  if (head === 'plan') return { kind: 'plan', classId: Number(rest[0]) };
  if (head === 'friend') return { kind: 'friend', classId: Number(rest[0]) };
  if (head === 'move') return { kind: 'move', bookingId: Number(rest[0]) };
  if (head === 'name') {
    return {
      kind: 'name',
      classId: Number(rest[0]),
      plan: rest[1],
      friendId: rest[2] ? Number(rest[2]) : 0,
    };
  }
  return { kind: 'unknown', raw: step };
}

export const Step = {
  none: '',
  booking: 'booking',
  group: 'group',
  style: 'style',
  class: 'class',
  faq: 'faq',
  support: 'support',
  personal: 'personal',
  pname: 'pname',
  pgoal: 'pgoal',
  ptime: 'ptime',
  pvenue: 'pvenue',
  parea: 'parea',
  preview: 'preview',
  pay: 'pay',
  await_photo: 'await_photo',
  plan: (classId) => `plan:${classId}`,
  friend: (classId) => `friend:${classId}`,
  move: (bookingId) => `move:${bookingId}`,
  name: (classId, plan, friendId = 0) =>
    friendId ? `name:${classId}:${plan}:${friendId}` : `name:${classId}:${plan}`,
};