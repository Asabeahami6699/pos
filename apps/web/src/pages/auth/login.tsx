// src/pages/auth/login.tsx
import React from 'react';
import { UnifiedLoginForm } from '../../components/auth/UnifiedLoginForm';

const LoginPage: React.FC = () => {
  return (
    <div className="page-shell min-h-screen flex items-center justify-center px-4 py-12">
      <UnifiedLoginForm defaultSection="staff" showBackToShop />
    </div>
  );
};

export default LoginPage;
