import React, { useState } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ConfirmProvider, useConfirm } from '../../contexts/ConfirmContext';

const DemoAction = () => {
  const confirm = useConfirm();
  const [result, setResult] = useState('none');

  const handleDelete = async () => {
    const ok = await confirm({
      title: 'Delete Record',
      description: 'This record will be permanently deleted.',
      confirmLabel: 'Delete Now',
      variant: 'danger',
    });
    setResult(ok ? 'confirmed' : 'cancelled');
  };

  return (
    <div>
      <button type="button" onClick={handleDelete}>
        Trigger Delete
      </button>
      <span data-testid="confirm-result">{result}</span>
    </div>
  );
};

describe('ConfirmProvider & ConfirmDialog', () => {
  test('resolves true when user confirms and false when cancelled', async () => {
    render(
      <ConfirmProvider>
        <DemoAction />
      </ConfirmProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Trigger Delete' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Delete Record');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.getByTestId('confirm-result')).toHaveTextContent('cancelled');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Trigger Delete' }));
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Delete Now' }));
    await waitFor(() => {
      expect(screen.getByTestId('confirm-result')).toHaveTextContent('confirmed');
    });
  });

  test('cancels cleanly when Escape key is pressed', async () => {
    render(
      <ConfirmProvider>
        <DemoAction />
      </ConfirmProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Trigger Delete' }));
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.getByTestId('confirm-result')).toHaveTextContent('cancelled');
    });
  });
});
