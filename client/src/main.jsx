import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import '@fontsource-variable/schibsted-grotesk';
import '@fontsource-variable/literata/opsz.css';     // with optical sizes: headings and reading text each get their own cut
import '@fontsource-variable/jetbrains-mono';
import './index.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
  <BrowserRouter>
    <AuthProvider>
      <App />
    </AuthProvider>
  </BrowserRouter>
  </StrictMode>,
)
