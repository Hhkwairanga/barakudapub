import React from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './lib/auth'
import { CartProvider } from './lib/cart'
import { Toaster } from './components/ui'
import StaffLayout, { RequireRole } from './components/StaffLayout'
import MenuPage from './pages/MenuPage'
import TrackOrder from './pages/TrackOrder'
import Login from './pages/staff/Login'
import Dashboard from './pages/staff/Dashboard'
import Orders from './pages/staff/Orders'
import MenuAdmin from './pages/staff/MenuAdmin'
import Inventory from './pages/staff/Inventory'
import Sales from './pages/staff/Sales'
import Team from './pages/staff/Team'

export default function App() {
  return (
    <AuthProvider>
      <CartProvider>
        <Routes>
          <Route path="/" element={<MenuPage />} />
          <Route path="/track" element={<TrackOrder />} />
          <Route path="/order/:code" element={<TrackOrder />} />
          <Route path="/staff/login" element={<Login />} />
          <Route path="/staff" element={<StaffLayout />}>
            <Route index element={<Dashboard />} />
            <Route path="orders" element={<Orders />} />
            <Route path="menu" element={<MenuAdmin />} />
            <Route path="inventory" element={<Inventory />} />
            <Route path="sales" element={<RequireRole roles={['ADMIN', 'CASHIER']}><Sales /></RequireRole>} />
            <Route path="team" element={<RequireRole roles={['ADMIN']}><Team /></RequireRole>} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <Toaster />
      </CartProvider>
    </AuthProvider>
  )
}
