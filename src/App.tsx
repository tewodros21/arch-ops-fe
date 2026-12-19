import { useEffect } from 'react'
import { Toaster } from 'react-hot-toast'
import { AuthProvider, useAuth } from '@/context/AuthContext'
import { ConfirmProvider } from '@/components/ui/ConfirmDialog'
import { startLiveConnection, stopLiveConnection } from '@/lib/live'
import { AppRoutes } from '@/routes'

function LiveSession() {
  const { profile } = useAuth()
  useEffect(() => {
    if (!profile) {
      stopLiveConnection()
      return
    }
    startLiveConnection()
    return () => stopLiveConnection()
  }, [profile?.id])
  return null
}

function App() {
  return (
    <AuthProvider>
      <ConfirmProvider>
        <LiveSession />
        <Toaster position="bottom-right" gutter={10} containerClassName="toaster" containerStyle={{ bottom: 20, right: 20 }} />
        <AppRoutes />
      </ConfirmProvider>
    </AuthProvider>
  )
}

export default App
