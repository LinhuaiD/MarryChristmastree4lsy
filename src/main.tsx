import { createRoot } from 'react-dom/client'
import App from './App'
import PasswordGate from './components/PasswordGate'
import './styles.css'

createRoot(document.getElementById('root')!).render(
  <PasswordGate>
    <App />
  </PasswordGate>,
)
