import React from 'react';
import { UnifiedLoginForm } from '../../../components/auth/UnifiedLoginForm';

export const CustomerLoginPage: React.FC = () => {
  return (
    <div className="py-6 sm:py-10 px-2">
      <UnifiedLoginForm defaultSection="customer" showBackToShop />
    </div>
  );
};
