import { Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import HomePage from './pages/HomePage';
import CatalogPage from './pages/CatalogPage';
import ProductDetailPage from './pages/ProductDetailPage';
import CartPage from './pages/CartPage';
import CheckoutPage from './pages/CheckoutPage';
import OrderConfirmationPage from './pages/OrderConfirmationPage';
import OrderTrackingPage from './pages/OrderTrackingPage';
import OrderLookupPage from './pages/OrderLookupPage';
import FavouritesPage from './pages/FavouritesPage';
import { FavouritesProvider } from './context/FavouritesContext';

export default function App() {
  return (
    <FavouritesProvider>
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="/pizzas" element={<CatalogPage category="pizza" title="Pizza Transmissions" subtitle="hand-tossed in hangar 18" />} />
        <Route path="/merch" element={<CatalogPage category="merch" title="Earthling Merchandise" subtitle="declassified gear" />} />
        <Route path="/favourites" element={<FavouritesPage />} />
        <Route path="/product/:id" element={<ProductDetailPage />} />
        <Route path="/cart" element={<CartPage />} />
        <Route path="/checkout" element={<CheckoutPage />} />
        <Route path="/order/:id" element={<OrderConfirmationPage />} />
        <Route path="/orders/track" element={<OrderLookupPage />} />
        <Route path="/orders/:id/track" element={<OrderTrackingPage />} />
        <Route path="*" element={<p className="text-center text-slate-500 py-20">404 — signal lost.</p>} />
      </Route>
    </Routes>
    </FavouritesProvider>
  );
}
