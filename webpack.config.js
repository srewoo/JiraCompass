const path = require('path');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const CopyWebpackPlugin = require('copy-webpack-plugin');

module.exports = {
  // 1. Set the mode to 'production' to remove the warning and enable optimizations
  mode: 'production',
  entry: {
    // Correctly define entry points
    popup: './index.js',
    sidepanel: './sidepanel.js',
    background: './background.js',
    content: './content.js'
  },
  output: {
    path: path.resolve(__dirname, 'dist'),
    // Use [name] to create separate files for each entry point
    filename: '[name].js',
  },
  module: {
    rules: [
      {
        test: /\.(js|jsx)$/,
        exclude: /node_modules/,
        use: {
          loader: 'babel-loader',
          options: {
            presets: ['@babel/preset-env', '@babel/preset-react'],
          },
        },
      },
      {
        test: /\.css$/,
        use: ['style-loader', 'css-loader', 'postcss-loader'],
      },
    ],
  },
  plugins: [
    new HtmlWebpackPlugin({
      template: './popup.html',
      filename: 'popup.html',
      chunks: ['popup'] 
    }),
    new HtmlWebpackPlugin({
      template: './sidepanel.html',
      filename: 'sidepanel.html',
      chunks: ['sidepanel'] 
    }),
    new CopyWebpackPlugin({
      patterns: [
        { from: 'manifest.json', to: 'manifest.json' },
        { from: 'help.html', to: 'help.html' },
        { 
          from: 'images', 
          to: 'images',
          noErrorOnMissing: true
        },
      ],
    }),
  ],
  resolve: {
    extensions: ['.js', '.jsx'],
  },
};
