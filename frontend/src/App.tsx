import { lazy, Suspense } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import Shell from './layouts/Shell'
import Dashboard from './pages/Dashboard'
import Shelters from './pages/Shelters'
import Inventory from './pages/Inventory'
import Intake from './pages/Intake'
import { offline } from './services/api'
import { useDemo } from './hooks/useDemo'
import Planner from './pages/Planner'
import Dispatch from './pages/Dispatch'
import Allocation from './pages/Allocation'
import Volunteers from './pages/Volunteers'
import Weather from './pages/Weather'
import Settings from './pages/Settings'
const Analytics = lazy(() => import('./pages/Analytics'))
export default function App() {
  const { guest } = useDemo()
  const sampleMode = offline || guest
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<Dashboard />} />
        <Route path="shelters" element={<Shelters />} />
        <Route path="inventory" element={<Inventory />} />
        <Route path="intake" element={<Intake />} />
        <Route path="allocation" element={sampleMode ? <Allocation /> : <Planner />} />
        <Route path="volunteers" element={sampleMode ? <Volunteers /> : <Dispatch />} />
        <Route path="weather" element={<Weather />} />
        <Route
          path="analytics"
          element={
            <Suspense fallback={<p role="status">Loading charts…</p>}>
              <Analytics />
            </Suspense>
          }
        />
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
