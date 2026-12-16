import React, { useState, useEffect } from 'react';
import { Modal } from '../Modal';
import { Input } from '../Input';
import { Select } from '../Select';
import { Button } from '../Button';

interface PaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  total: number;
  onPayment: (payment: {
    method: 'cash' | 'mobile_money' | 'card' | 'split';
    amount: number;
    cash_amount?: number;
    reference?: string;
    notes?: string;
  }) => void;
  submitting: boolean;
}

export const PaymentModal: React.FC<PaymentModalProps> = ({
  isOpen,
  onClose,
  total,
  onPayment,
  submitting,
}) => {
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'mobile_money' | 'card' | 'split'>(
    'cash',
  );
  const [amount, setAmount] = useState<string>(total.toFixed(2));
  const [cashAmount, setCashAmount] = useState<string>('0');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (isOpen) {
      setAmount(total.toFixed(2));
      setCashAmount((total / 2).toFixed(2));
      setReference('');
      setNotes('');
      setPaymentMethod('cash');
    }
  }, [isOpen, total]);

  const formatAmount = (value: string) => {
    const num = parseFloat(value);
    if (isNaN(num)) return '';
    return num.toFixed(2);
  };

  const cashPart = Math.min(total, Math.max(0, parseFloat(cashAmount) || 0));
  const otherPart = Math.max(0, total - cashPart);

  const handleSubmit = () => {
    if (paymentMethod === 'split' && cashPart <= 0) {
      return;
    }
    onPayment({
      method: paymentMethod,
      amount: parseFloat(amount),
      cash_amount:
        paymentMethod === 'cash'
          ? total
          : paymentMethod === 'split'
            ? cashPart
            : 0,
      reference,
      notes,
    });
  };

  const calculateChange = () => {
    const paid = parseFloat(amount) || 0;
    return Math.max(0, paid - total);
  };

  const canSubmit =
    parseFloat(amount) > 0 &&
    (paymentMethod !== 'split' || (cashPart > 0 && cashPart < total + 0.001));

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Complete Payment">
      <div className="space-y-6">
        <div className="bg-secondary/60 p-4 rounded-xl text-center">
          <p className="text-sm text-muted-foreground">Total Amount</p>
          <p className="text-3xl font-bold text-indigo-600">₵{total.toFixed(2)}</p>
        </div>

        <Select
          label="Payment Method"
          value={paymentMethod}
          onChange={(value) => setPaymentMethod(value as typeof paymentMethod)}
          options={[
            { value: 'cash', label: 'Cash' },
            { value: 'mobile_money', label: 'Mobile Money' },
            { value: 'card', label: 'Card' },
            { value: 'split', label: 'Split Payment' },
          ]}
          required
        />

        {paymentMethod === 'split' && (
          <div className="space-y-3 rounded-xl border border-border bg-card p-3">
            <Input
              label="Cash portion (drawer)"
              type="number"
              step="0.01"
              value={cashAmount}
              onChange={(e) => setCashAmount(formatAmount(e.target.value))}
              required
            />
            <p className="text-xs text-muted-foreground">
              Cash ₵{cashPart.toFixed(2)} · Other ₵{otherPart.toFixed(2)}
            </p>
          </div>
        )}

        <div>
          <div className="flex justify-between items-center mb-1">
            <label className="text-sm font-medium text-foreground">Amount Received</label>
            {parseFloat(amount) === total && (
              <span className="text-xs text-indigo-600 font-medium">Auto-filled</span>
            )}
          </div>
          <Input
            type="number"
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(formatAmount(e.target.value))}
            required
            className="font-bold text-lg"
          />
        </div>

        {paymentMethod === 'mobile_money' && (
          <Input
            label="Transaction Reference"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder="MoMo reference"
          />
        )}

        {paymentMethod === 'cash' && parseFloat(amount) > total && (
          <div className="bg-emerald-500/10 p-3 rounded-lg border border-emerald-500/20">
            <p className="text-sm text-green-800 font-medium">
              Change: <span className="font-bold">₵{calculateChange().toFixed(2)}</span>
            </p>
          </div>
        )}

        <Input
          label="Payment Notes (Optional)"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="e.g., Customer receipt number"
        />

        <div className="flex justify-end space-x-3 pt-4">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            loading={submitting}
            disabled={submitting || !canSubmit}
          >
            Complete Payment
          </Button>
        </div>
      </div>
    </Modal>
  );
};
