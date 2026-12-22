import { describe, it, expect } from 'vitest';
import { missingTicketFields, isEgMobile } from '../ticketRequired';

describe('خانات التذكرة الإجبارية', () => {
  const full = { customerName: 'أحمد', customerPhone: '01012345678', device: 'غلاية', deviceModel: 'غلاية 2', deviceSerial: 'SN1', warrantyStatus: 'out_of_warranty', assignedMaintenanceCenter: 'مركز المعادي', status: 'received_maintenance' };
  it('كاملة = مفيش ناقص', () => expect(missingTicketFields(full)).toEqual([]));
  it('بيرجّع الناقص بالاسم', () => {
    const m = missingTicketFields({ ...full, deviceModel: '', status: '', assignedMaintenanceCenter: '  ' }).map((x) => x.key);
    expect(m).toEqual(['deviceModel', 'assignedMaintenanceCenter', 'status']);
  });
  it('الموبايل لازم يبقى صح', () => {
    expect(isEgMobile('010 1234 5678')).toBe(true);
    expect(isEgMobile('+201012345678')).toBe(true);
    expect(isEgMobile('0225551234')).toBe(false);
    expect(missingTicketFields({ ...full, customerPhone: '0109' })[0].key).toBe('customerPhone');
  });
});
