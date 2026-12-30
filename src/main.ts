import './styles/main.css';
import { mountWorkbench } from './ui/app';

const root = document.getElementById('app');
if (!root) {
  throw new Error('Application mount container "#app" was not found.');
}

mountWorkbench(root);
