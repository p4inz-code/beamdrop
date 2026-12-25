cask "beamdrop" do
  version "6.0.0"
  sha256 "dc38d5d46b6c42b82f84cdcfa479e2c80a68936f640419136cecbfd00756f496"

  url "https://github.com/p4inz-code/beamdrop/releases/download/v#{version}/BeamDrop-#{version}-arm64.dmg"
  name "BeamDrop"
  desc "Zero-cloud 1 TB local file transfer and studio pipeline suite"
  homepage "https://p4inz-code.github.io/beamdrop/"

  app "BeamDrop.app"
end
